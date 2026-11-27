_:
    @just --list

# Start the local preview server for the transcript viewer
preview:
    node scripts/preview/server.js

# Run the test suite
test:
    node --test tests/*.test.js
