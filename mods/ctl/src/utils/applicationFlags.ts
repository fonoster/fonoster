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

/** Flags shared by `applications:create` and `applications:update` (a stream or an Autopilot agent). */
export const applicationFlags = {
  "from-file": Flags.string({
    char: "f",
    description:
      "a YAML or JSON file with the Application (an `agent` key makes it an Autopilot agent)"
  }),
  name: Flags.string({ char: "n", description: "the Application name" }),
  url: Flags.string({
    char: "u",
    description: "the stream's WebSocket URL (ws:// or wss://)"
  }),
  protocol: Flags.string({
    description: "the protocol the stream speaks",
    options: ["fonoster", "twilio"]
  }),
  agent: Flags.string({
    char: "a",
    description:
      "a YAML or JSON agent file; makes it an Autopilot agent (hosted by Fonoster)"
  }),
  voice: Flags.string({
    description: "TTS voice as a catalog id (e.g. deepgram/aura-2-thalia-en)"
  }),
  language: Flags.string({ description: "speech language (e.g. en-US)" }),
  "stt-model": Flags.string({
    description: "STT model as a catalog id (e.g. deepgram/nova-3)"
  }),
  "tts-model": Flags.string({
    description: "TTS model as a catalog id (e.g. deepgram/aura-2)"
  }),
  "silence-timeout": Flags.integer({
    description: "milliseconds of caller silence before a silence event"
  }),
  patience: Flags.string({
    description: "how long to wait before taking the turn",
    options: ["low", "normal", "high"]
  }),
  speed: Flags.custom<number>({
    description:
      "speech speed, from 0.7 to 1.2; 1.0 is the voice's normal pace",
    parse: async (input) => {
      const speed = Number(input);
      if (!input.trim() || Number.isNaN(speed))
        throw new Error(`--speed must be a number, from 0.7 to 1.2`);
      return speed;
    }
  })(),
  "audio-codec": Flags.string({
    description: "audio frames for fonoster-protocol streams",
    options: ["pcm16", "pcmu"]
  }),
  "audio-rate": Flags.integer({
    description:
      "audio sample rate for fonoster-protocol streams: 8000, 16000 or 24000 (pcmu is 8000 only)"
  }),
  "fallback-app": Flags.string({
    description: "the Application to hand the call to when this one fails"
  }),
  "fallback-message": Flags.string({
    description:
      "what the caller hears when the app fails and no fallback app answers"
  }),
  listener: Flags.string({
    char: "l",
    description:
      "a listen-only socket: <wss-url>[,inbound|outbound|both] (repeatable, at most 4)",
    multiple: true
  }),
  "clear-listeners": Flags.boolean({
    description:
      "remove the current listeners (update; combine with --listener to replace)",
    default: false
  }),
  recording: Flags.string({
    description: "the recording policy",
    options: ["off", "on"]
  }),
  amd: Flags.boolean({
    description:
      "answering-machine detection: the app gets one amd.result per call (--no-amd turns it off)",
    allowNo: true
  }),
  "amd-window": Flags.integer({
    description:
      "milliseconds of caller audio AMD classifies (500 to 15000, default 4000); implies --amd"
  }),
  "amd-hangup": Flags.boolean({
    description:
      "hang up when AMD finds voicemail, a machine or an IVR; implies --amd (--no-amd-hangup keeps the call up)",
    allowNo: true
  }),
  "noise-cancelling": Flags.string({
    description:
      "noise cancelling on the caller's audio: none, or a noise-cancelling provider in your catalog (such as aicoustics)"
  })
};
