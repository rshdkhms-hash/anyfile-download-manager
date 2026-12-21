# AnyFile Downloads

A cross-platform desktop download manager for direct HTTP and HTTPS links. Downloads are saved as received, so the app does not restrict file extensions or attempt to convert file formats.

## Features

- Download arbitrary file types from direct web links.
- Pause, resume, cancel, and monitor up to three concurrent downloads.
- Resume partial files when the server supports HTTP range requests.
- Use a custom save folder and server-provided filenames.
- Keep download controls isolated from the renderer with Electron's context isolation.

This app does not retrieve files from streaming services or bypass authentication and access controls. Use links you are authorized to download.

## Run locally

Requires Node.js and npm.

```sh
npm install
npm start
```

Run the built-in tests with `npm test`.
