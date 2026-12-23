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
import { expect } from "chai";
import { ElevenLabsVoice, ElevenLabsVoiceDetails } from "../../src/tts/ElevenLabs";

const RETIRING_DEC31_IDS = new Set([
  "EXAVITQu4vr4xnSDxMaL",
  "FGY2WhTYpPnrIDTdsKH5",
  "IKne3meq5aSn9XLyUdCD",
  "JBFqnCBsd6RMkjVDRZzb",
  "N2lVS1w4EtoT3dr4eOWO",
  "TX3LPaxmHKxFdv7VOQHJ",
  "Xb7hH8MSUJpSbSDYk0k2",
  "XrExE9yKIg1WjnnlVkGX",
  "bIHbv24MWmeRgasZH58o",
  "cgSgspJ2msm6clMCkdW9",
  "cjVigY5qzO86Huf0OWal",
  "iP95p4xoKVk53GoZ742B",
  "nPczCjzI2devNBz1zQrb",
  "onwK4e9ZLuTAKqWW03F9",
  "pFZP5JQG7iQjIQuC4Bku",
  "pqHfZKP75CvOlQylNhV4"
]);

describe("@common/tts ElevenLabsVoice", function () {
  it("contains no retiring December 31, 2026 Default voice IDs", function () {
    const ids = Object.values(ElevenLabsVoice);
    expect(ids).to.have.length(16);
    for (const id of ids) {
      expect(id).to.match(/^[A-Za-z0-9]{20}$/);
      expect(RETIRING_DEC31_IDS.has(id)).to.equal(false);
    }
    expect(ElevenLabsVoiceDetails.map((v) => v.name)).to.deep.equal(ids);
  });
});
