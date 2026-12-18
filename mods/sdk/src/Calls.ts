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
import { DialStatus } from "@fonoster/common";
import {
  BaseApiObject,
  CallDetailRecord,
  CreateCallRequest,
  ListCallsRequest,
  ListCallsResponse
} from "@fonoster/types";
import { Struct } from "google-protobuf/google/protobuf/struct_pb";
import { makeRpcRequest } from "./client/makeRpcRequest";
import { FonosterClient } from "./client/types";
import { getEnumKey } from "./client/utils";
import {
  CallDetailRecord as CallDetailRecordPB,
  CallDirection,
  CallStatus,
  CallType,
  CreateCallRequest as CreateCallRequestPB,
  CreateCallResponse as CreateCallResponsePB,
  EndCallRequest as EndCallRequestPB,
  GetCallRequest as GetCallRequestPB,
  ListCallsRequest as ListCallsRequestPB,
  ListCallsResponse as ListCallsResponsePB,
  TrackCallRequest as TrackCallRequestPB
} from "./generated/node/calls_pb";
import { asStructInput, dialStatusToString } from "./utils";

/** One TrackCall update; the one that ends an unanswered call also says why (e.g. USER_BUSY). */
type CallStatusUpdate = {
  status: DialStatus;
  hangupCause?: CallDetailRecord["status"];
};

/**
 * @classdesc Fonoster Calls, part of the Fonoster Media subsystem,
 * allows you to create, list, and track calls in your deployment.
 * Note that an active Fonoster deployment is required.
 *
 * @example
 *
 * const SDK = require("@fonoster/sdk");
 *
 * async function main(request) {
 *   const apiKey = "your-api-key";
 *   const apiSecret = "your-api-secret"
 *   const accessKeyId = "WO00000000000000000000000000000000";
 *
 *   try {
 *     const client = SDK.Client({ accessKeyId });
 *     await client.loginWithApiKey(apiKey, apiSecret);
 *
 *     const calls = new SDK.Calls(client);
 *     const response = await calls.createCall(request);
 *
 *     console.log(response); // successful response
 *   } catch (e) {
 *     console.error(e); // an error occurred
 *   }
 * }
 *
 * const request = {
 *   from: "+18287854037",
 *   to: "+17853178070",
 *   appRef: "00000000-0000-0000-0000-000000000000"
 * };
 *
 * main(request);
 */
class Calls {
  private readonly client: FonosterClient;
  /**
   * Constructs a new Calls object.
   *
   * @param {FonosterClient} client - Client object with underlying implementations to make requests to Fonoster's API
   * @see AbstractClient
   * @see FonosterClient
   */
  constructor(client: FonosterClient) {
    this.client = client;
  }

  /**
   * Creates a new Call in the Workspace.
   *
   * @param {CreateCallRequest} request - The request object that contains the necessary information to create a new Call
   * @param {string} request.from - The number that originated the call
   * @param {string} request.to - The number that received the call
   * @param {string} request.appRef - The reference of the App that will handle the call
   * @param {number} request.timeout - The time in seconds to wait for the call to be answered. Default is 60 seconds
   * @param {Record<string, string>} request.metadata - Optional metadata to be sent to the App. For Autopilot applications, this is added to the context of the conversation.
   * @return {{ref: string, statusStream: AsyncGenerator<CallStatusUpdate>}} - The response object that contains the Call reference and a stream of status updates; the update that ends an unanswered call also says why (hangupCause, e.g. USER_BUSY)
   * @see DialStatus
   * @example
   * const calls = new SDK.Calls(client); // Existing client object
   *
   * const request = {
   *   from: "+18287854037",
   *   to: "+17853178070",
   *   appRef: "00000000-0000-0000-0000-000000000000",
   *   timeout: 30,
   *   metadata: {
   *     "name": "John Doe",
   *     "preferredLanguage": "en-US"
   *   }
   * };
   *
   * const response = await calls.createCall(request);
   * const { ref, statusStream } = response;
   *
   * console.log(ref); // Call reference
   *
   * for await (const status of statusStream) {
   *  console.log(status); // Streamed status
   * }
   */
  async createCall(request: CreateCallRequest): Promise<{
    ref: string;
    statusStream: AsyncGenerator<CallStatusUpdate>;
  }> {
    const client = this.client.getCallsClient();

    const response = await makeRpcRequest<
      CreateCallRequestPB,
      CreateCallResponsePB,
      CreateCallRequest,
      BaseApiObject
    >({
      method: client.createCall.bind(client),
      requestPBObjectConstructor: CreateCallRequestPB,
      metadata: this.client.getMetadata(),
      request: {
        ...request,
        // fromJavaScript(undefined) is an empty Struct, the same as {}.
        metadata: Struct.fromJavaScript(
          asStructInput(request.metadata ?? {})
        ) as unknown as Record<string, unknown>
      }
    });

    const trackCallRequest = new TrackCallRequestPB();
    trackCallRequest.setRef(response.ref);

    const call = client.trackCall(trackCallRequest, this.client.getMetadata());

    // Listeners must be attached synchronously, right after the stream is
    // created. `statusStreamGenerator` below is an async generator, whose
    // body (including any call.on(...) registrations placed inside it)
    // only runs once the caller starts iterating it. If the stream emits
    // "error" before that first iteration, Node's EventEmitter has no
    // listener to call and throws, crashing the process instead of
    // surfacing as a rejected promise the caller can catch.
    const queue: Array<{ status: number; hangupCause?: number }> = [];
    let done = false;
    let streamError: Error | null = null;

    call.on("data", (response) => {
      const data = response.toObject();
      queue.push(data as { status: number; hangupCause?: number });
    });

    call.on("end", () => {
      done = true;
    });

    call.on("error", (err: Error) => {
      streamError = err instanceof Error ? err : new Error(String(err));
      done = true;
    });

    async function* statusStreamGenerator(): AsyncGenerator<CallStatusUpdate> {
      // eslint-disable-next-line no-loops/no-loops
      while (!done || queue.length > 0) {
        if (queue.length > 0) {
          const data = queue.shift()!;
          // UNKNOWN (0) means none.
          const hangupCause = data.hangupCause
            ? getEnumKey("hangupCause", data.hangupCause, [
                ["hangupCause", CallStatus]
              ])
            : undefined;
          yield {
            status: dialStatusToString(data.status),
            ...(hangupCause ? { hangupCause } : {})
          } as CallStatusUpdate;
        } else {
          await new Promise<void>((resolve) => setTimeout(resolve, 50));
        }
      }

      if (streamError) {
        throw streamError;
      }
    }

    const statusStream = statusStreamGenerator();

    return { ref: response.ref, statusStream };
  }

  /**
   * Retrieves an existing Call in the Workspace.
   *
   * @param {string} ref - The reference of the Call to retrieve
   * @return {Promise<CallDetailRecord>} - The response object that contains the Call detail
   * @example
   * const calls = new SDK.Calls(client); // Existing client object
   *
   * const ref = "00000000-0000-0000-0000-000000000000";
   *
   * calls
   *   .getCall(ref)
   *   .then(console.log) // successful response
   *   .catch(console.error); // an error occurred
   */
  async getCall(ref: string) {
    const client = this.client.getCallsClient();
    return await makeRpcRequest<
      GetCallRequestPB,
      CallDetailRecordPB,
      BaseApiObject,
      CallDetailRecord
    >({
      method: client.getCall.bind(client),
      requestPBObjectConstructor: GetCallRequestPB,
      metadata: this.client.getMetadata(),
      request: { ref },
      enumMapping: [
        ["type", CallType],
        ["status", CallStatus],
        ["direction", CallDirection],
        ["amdStatus", CallDetailRecordPB.AmdStatus]
      ]
    });
  }

  /**
   * Ends a live Call of the Workspace, while it rings or after it is answered.
   * A Call ended while ringing is recorded as a failed Call and its `statusStream`
   * ends with `FAILED`; an answered Call ended this way is recorded with end reason
   * `app_hangup`. A Call that already ended resolves too. An unknown Call, or one
   * of another Workspace, rejects with NOT_FOUND.
   *
   * @param {string} ref - The reference of the Call to end
   * @return {Promise<void>} - Resolves once the Call's media node was told to end it
   * @example
   * const calls = new SDK.Calls(client); // Existing client object
   *
   * const { ref } = await calls.createCall({
   *   from: "+18095550100",
   *   to: "+18295550123",
   *   appRef: "00000000-0000-0000-0000-000000000000"
   * });
   *
   * // While it rings, or after it is answered:
   * calls
   *   .endCall(ref)
   *   .then(() => console.log("Call ended")) // successful response
   *   .catch(console.error); // an error occurred
   */
  async endCall(ref: string): Promise<void> {
    const client = this.client.getCallsClient();
    await makeRpcRequest<EndCallRequestPB, null, { ref: string }, never>({
      method: client.endCall.bind(client),
      requestPBObjectConstructor: EndCallRequestPB,
      metadata: this.client.getMetadata(),
      request: { ref }
    });
  }

  /**
   * Retrieves a list of Calls from a Workspace.
   *
   * @param {ListCallsRequest} request - The request object that contains the necessary information to retrieve a list of Calls
   * @param {number} request.pageSize - The number of Calls to retrieve
   * @param {string} request.pageToken - The token to retrieve the next page of Calls
   * @param {string} request.appRef - Optional. Lists only the Calls the App with this reference handled
   * @param {string} request.from - Optional. Lists only the Calls whose caller is exactly this value, as the Call
   * carried it (e.g. "+15551234567", "sip:+15551234567@carrier.example;user=phone"). There is no normalization:
   * "+15551234567" does not match "tel:+15551234567". At most 256 characters, no control characters
   * (CR, LF, NUL...); otherwise the request fails with INVALID_ARGUMENT
   * @param {string} request.to - Optional. Lists only the Calls whose callee is exactly this value; same rules as `from`
   * @return {Promise<ListCallsResponse>} - The response object that contains the list of Calls
   * @example
   * const calls = new SDK.Calls(client); // Existing client object
   *
   * const request = {
   *   pageSize: 10,
   *   pageToken: "00000000-0000-0000-0000-000000000000",
   *   appRef: "00000000-0000-0000-0000-000000000000", // Optional: only this App's Calls
   *   from: "+15551234567" // Optional: only Calls from this number (exact match)
   * };
   *
   * calls
   *   .listCalls(request)
   *   .then(console.log) // successful response
   *   .catch(console.error); // an error occurred
   */
  async listCalls(request: ListCallsRequest): Promise<ListCallsResponse> {
    const client = this.client.getCallsClient();
    return await makeRpcRequest<
      ListCallsRequestPB,
      ListCallsResponsePB,
      ListCallsRequest,
      ListCallsResponse
    >({
      method: client.listCalls.bind(client),
      requestPBObjectConstructor: ListCallsRequestPB,
      metadata: this.client.getMetadata(),
      request,
      enumMapping: [
        ["type", CallType],
        ["status", CallStatus],
        ["direction", CallDirection],
        ["amdStatus", CallDetailRecordPB.AmdStatus]
      ],
      repeatableObjectMapping: [["itemsList", CallDetailRecordPB]]
    });
  }
}

export { Calls };
