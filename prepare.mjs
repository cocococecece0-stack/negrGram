import { getTdjson } from "prebuilt-tdlib";
import { copyFileSync } from "node:fs";
copyFileSync(getTdjson(), "src-tauri/tdjson.bin");
