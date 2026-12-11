// Runs in the browser: attach the app to the markup the server already sent.
import { hydrate, readState } from "../../dist/hydrate.js";
import { App } from "./app.js";

hydrate(document.getElementById("app"), () => App(readState()));
