// Wrapper around Tesseract.js worker that silences benign C++ WASM stderr
// diagnostic lines (which Chrome Developer Mode surfaces as red "Errors"
// on chrome://extensions). Real errors still pass straight through.
'use strict';

const BENIGN_STDERR_RE =
  /^(Warning: Parameter not found:|Estimating resolution as |Detected \d+ diacritics|Invalid resolution \d+ dpi)/;

const origConsoleError = console.error.bind(console);
console.error = (...args) => {
  if (args.length === 1 && typeof args[0] === 'string' && BENIGN_STDERR_RE.test(args[0].trim())) {
    return;
  }
  origConsoleError(...args);
};

importScripts('worker.min.js');
