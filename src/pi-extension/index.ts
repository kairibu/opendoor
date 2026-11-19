// ---------------------------------------------------------------------------
// Opendoor Pi extension entry (package.json `pi.extensions`, bundled by
// scripts/build-plugin.mjs to dist/pi-extension/index.js): registers BOTH
// opendoor prompt commands.
//
//   /opendoor-review <UID> [instruction…] — start an independent Doorstop
//     review conversation for a requirement UID (public review metadata).
//   /opendoor-setup [instruction…] — start an independent Doorstop
//     project-setup conversation (no metadata; the instruction delegates the
//     procedure to the `doorstop-setup` skill).
//
// Zero runtime imports beyond the two sibling extension modules (inlined by
// the bundle); the host `ExtensionAPI` type erases at build.
// ---------------------------------------------------------------------------

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import opendoorReviewExtension from "./opendoor-review.js";
import opendoorSetupExtension from "./opendoor-setup.js";

export default function opendoorExtension(pi: ExtensionAPI): void {
  opendoorReviewExtension(pi);
  opendoorSetupExtension(pi);
}
