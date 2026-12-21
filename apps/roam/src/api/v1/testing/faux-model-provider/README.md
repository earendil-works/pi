# Test model provider

A model provider for tests (`TEST_MODEL_PROVIDER`, `/v1/testing`): its faux models answer as each test scripts them, with
no network and no keys. `testServer` loads it as one of Pi's own plugins, so it may hold its `pi.*` name.
