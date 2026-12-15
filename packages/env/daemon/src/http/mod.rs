//! `pi-env http` (docs/http.md): HTTP requests from this machine for a client on another one. It speaks the wire
//! protocol of `serve` (the link of `crate::link`) with only `hello`, `http` and `httpCredit`. Each request runs on a
//! thread of its own (`request.rs`) through the shared connections of `connections.rs`; at most 64 run at once, later
//! ones wait.

mod cancel;
mod connections;
mod credit;
mod proxy;
mod request;
#[cfg(test)]
mod tests;
mod url;

use crate::errors::Failure;
use crate::frame::{self, CANCEL, ERROR, Frame, REQUEST, RESULT};
use crate::output::Output;
use crate::{link, sys};
use cancel::Cancel;
use connections::Client;
use credit::Credit;
use std::collections::HashMap;
use std::io::{self, Read};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

/// Requests that run at once; later ones wait for a free place.
const MAX_REQUESTS: usize = 64;
/// How often idle connections past their time are closed.
const SWEEP_INTERVAL: Duration = Duration::from_secs(5);

/// Run the mode over stdin and stdout until stdin ends or the client goes silent.
pub fn serve(token: &str) -> io::Result<()> {
    let client = Arc::new(Client::new(proxy::Proxies::from_env(|name| {
        std::env::var(name).ok()
    })));
    {
        let client = client.clone();
        thread::spawn(move || {
            loop {
                thread::sleep(SWEEP_INTERVAL);
                client.sweep();
            }
        });
    }
    // Nothing outlives the mode: its sockets close with the process.
    link::stdio(
        token,
        || std::process::exit(0),
        |output, input| serve_frames(output, input, &client),
    )
}

/// The requests in flight, by id, for cancels and credit; and the places of the 64 that run at once.
#[derive(Default)]
struct Requests {
    flights: Mutex<HashMap<u32, Flight>>,
    running: Mutex<usize>,
    freed: Condvar,
}

/// What reaches a request in flight from the frames after it.
#[derive(Clone)]
struct Flight {
    cancel: Arc<Cancel>,
    credit: Arc<Credit>,
}

fn serve_frames(
    output: &Arc<Output>,
    input: &mut dyn Read,
    client: &Arc<Client>,
) -> io::Result<()> {
    let requests = Arc::new(Requests::default());
    while let Some(request) = frame::read_frame(input)? {
        match request.kind {
            REQUEST => start(request, output, client, &requests),
            CANCEL => {
                let flight = requests.flights.lock().unwrap().get(&request.id).cloned();
                if let Some(flight) = flight {
                    flight.cancel.cancel();
                }
            }
            _ => {}
        }
    }
    Ok(())
}

/// Answer `hello` and `httpCredit` at once, in arrival order; run `http` on a thread of its own once it has a place.
fn start(request: Frame, output: &Arc<Output>, client: &Arc<Client>, requests: &Arc<Requests>) {
    let id = request.id;
    let op = request.json["op"].as_str().unwrap_or_default();
    let parsed = match op {
        _ if request.json.is_null() => Err(Failure::new("EINVAL", "invalid JSON")),
        "hello" => Ok(None),
        "httpCredit" => {
            let reply = requests.grant(&request.json);
            return output.control(reply_frame(id, reply));
        }
        "http" => request::Request::from_json(&request.json).map(Some),
        _ => Err(Failure::new("EINVAL", format!("unknown operation {op}"))),
    };
    let parsed = match parsed {
        Ok(Some(parsed)) => parsed,
        Ok(None) => {
            let hello = crate::hello(&sys::tmpdir(), &["http"]);
            return output.control(Frame::new(RESULT, id, hello));
        }
        Err(failure) => return output.control(Frame::new(ERROR, id, failure.to_json())),
    };
    // Registered before the request runs, so a cancel or credit right behind it is not lost.
    let flight = Flight {
        cancel: Arc::new(Cancel::default()),
        credit: Arc::new(Credit::default()),
    };
    requests.flights.lock().unwrap().insert(id, flight.clone());
    let spawned = thread::Builder::new().spawn({
        let (output, client, requests) = (output.clone(), client.clone(), requests.clone());
        move || {
            let Flight { cancel, credit } = flight;
            let result = requests.enter(&cancel).and_then(|()| {
                let result = request::run(
                    id,
                    &parsed,
                    request.payload,
                    &client,
                    &output,
                    &cancel,
                    &credit,
                );
                requests.leave();
                result
            });
            requests.flights.lock().unwrap().remove(&id);
            // Behind the request's body events, which are bulk output too.
            output.bulk(reply_frame(id, result), None);
        }
    });
    if let Err(error) = spawned {
        requests.flights.lock().unwrap().remove(&id);
        let failure = Failure::new("EAGAIN", error.to_string());
        output.control(Frame::new(ERROR, id, failure.to_json()));
    }
}

fn reply_frame(id: u32, result: Result<serde_json::Value, Failure>) -> Frame {
    match result {
        Ok(json) => Frame::new(RESULT, id, json),
        Err(failure) => Frame::new(ERROR, id, failure.to_json()),
    }
}

impl Requests {
    /// `httpCredit { target, bytes }`: allow request `target` to send `bytes` more of its body.
    fn grant(&self, json: &serde_json::Value) -> Result<serde_json::Value, Failure> {
        let (Some(target), Some(bytes)) = (json["target"].as_u64(), json["bytes"].as_u64()) else {
            return Err(Failure::new("EINVAL", "httpCredit needs target and bytes"));
        };
        let flights = self.flights.lock().unwrap();
        let flight = u32::try_from(target)
            .ok()
            .and_then(|target| flights.get(&target))
            .ok_or_else(|| Failure::new("EBADF", "no such request"))?;
        flight.credit.grant(bytes);
        Ok(serde_json::json!({}))
    }

    /// Wait for one of the places, unless cancelled first.
    fn enter(self: &Arc<Self>, cancel: &Cancel) -> Result<(), Failure> {
        {
            let requests = self.clone();
            // Under the lock, so the wakeup cannot fall between the check below and the wait.
            cancel.on_cancel(move || {
                let _running = requests.running.lock().unwrap();
                requests.freed.notify_all();
            })?;
        }
        let mut running = self.running.lock().unwrap();
        while *running >= MAX_REQUESTS {
            if cancel.aborted() {
                return Err(cancel::aborted());
            }
            running = self.freed.wait(running).unwrap();
        }
        *running += 1;
        Ok(())
    }

    fn leave(&self) {
        *self.running.lock().unwrap() -= 1;
        self.freed.notify_all();
    }
}
