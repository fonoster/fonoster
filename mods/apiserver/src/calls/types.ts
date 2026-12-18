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
import { DialStatus, GrpcErrorMessage } from "@fonoster/common";
import {
  CallDetailRecord,
  CallStatus,
  CallType,
  CreateCallRequest
} from "@fonoster/types";

type ListCallsRequest = {
  after?: string;
  before?: string;
  type?: CallType;
  status?: CallStatus;
  from?: string;
  to?: string;
  appRef?: string;
  pageSize?: number;
  pageToken?: string;
};

type ListCallsResponse = {
  nextPageToken: string;
  items: CallDetailRecord[];
};

type GetCallRequest = {
  ref: string;
};

type EndCallRequest = {
  ref: string;
};

type CallPublisher = {
  /** Resolves once a Roomr node has accepted the call; rejects with a CallPlacementError. */
  publishCall: (
    event: CreateCallRequest & { ref: string; accessKeyId: string }
  ) => Promise<void> | void;
};

/** Why CreateCall could not place a call: `no_capacity`, `unavailable` or a node's code. */
class CallPlacementError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "CallPlacementError";
  }
}

type TrackCallResponse = {
  ref: string;
  status: DialStatus;
  /** Why the dial ended, on the message that ends an unanswered or failed call (as its record says). */
  hangupCause?: CallStatus;
};

type CallStream = {
  write: (data: TrackCallResponse | GrpcErrorMessage) => void;
  end: () => void;
  /** The gRPC stream's events ("cancelled" when the client goes away). */
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
};

type TrackCallSubscriber = {
  events: {
    on: (event: string, cb: (data: TrackCallResponse | Error) => void) => void;
  };
};

export {
  CallPlacementError,
  CallPublisher,
  CallStream,
  CreateCallRequest,
  EndCallRequest,
  GetCallRequest,
  ListCallsRequest,
  ListCallsResponse,
  TrackCallResponse,
  TrackCallSubscriber
};
