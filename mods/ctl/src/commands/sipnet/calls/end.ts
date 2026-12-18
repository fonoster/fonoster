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
import * as SDK from "@fonoster/sdk";
import { Args } from "@oclif/core";
import { AuthenticatedCommand } from "../../../AuthenticatedCommand";

export default class End extends AuthenticatedCommand<typeof End> {
  static override readonly description =
    "end a live call of the active Workspace";
  static override readonly examples = [
    "<%= config.bin %> <%= command.id %> 9d7a9b63-9a8d-4150-a2b9-0df3301a4944"
  ];
  static override readonly args = {
    ref: Args.string({
      description: "the Call's reference",
      required: true
    })
  };

  public async run(): Promise<void> {
    const { args } = await this.parse(End);
    const { ref } = args;
    const client = await this.createSdkClient();
    const calls = new SDK.Calls(client);
    await calls.endCall(ref);
    this.log("Done!");
  }
}
