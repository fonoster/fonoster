/**
 * Copyright (C) 2025 by Fonoster Inc (https://fonoster.com)
 * http://github.com/fonoster/fonoster
 *
 * This file is part of Fonoster
 *
 * Licensed under the MIT License (the "License");
 * you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 *
 *    https://opensource.org/licenses/MIT
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { Flags } from "@oclif/core";

/** The flags sipnet:trunks:create and sipnet:trunks:update share. */
const trunkFlags = {
  "rewrite-from-with-number": Flags.boolean({
    description:
      "put the caller's number in the From header of outbound calls (on for new trunks)",
    allowNo: true
  })
};

/**
 * The flag as a request field, only when one of its two forms was given: left out, a new Trunk
 * has it on and an update keeps the Trunk's value.
 */
function rewriteFromWithNumberOf(flags: {
  "rewrite-from-with-number"?: boolean;
}): { rewriteFromWithNumber?: boolean } {
  const value = flags["rewrite-from-with-number"];
  return value === undefined ? {} : { rewriteFromWithNumber: value };
}

export { rewriteFromWithNumberOf, trunkFlags };
