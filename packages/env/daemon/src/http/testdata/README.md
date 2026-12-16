Test certificates for `src/http/tests.rs`, valid until 2126 (DER):

- `ca.der`: a test CA, `CN=pi-env test CA`.
- `leaf.der`, `leaf.key.der` (PKCS #8): a server certificate for `DNS:localhost` and `DNS:mcp.test` (a name that
  never resolves; the tests' proxy connects it to the server), signed by the CA.

Made with OpenSSL:

```sh
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ca.key -out ca.pem -days 36500 \
  -subj "/CN=pi-env test CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign"
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout leaf.key -out leaf.csr -subj "/CN=localhost"
printf "subjectAltName=DNS:localhost,DNS:mcp.test\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n" > ext.cnf
openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out leaf.pem -days 36500 -extfile ext.cnf
openssl x509 -in ca.pem -outform DER -out ca.der
openssl x509 -in leaf.pem -outform DER -out leaf.der
openssl pkcs8 -topk8 -nocrypt -in leaf.key -outform DER -out leaf.key.der
```
