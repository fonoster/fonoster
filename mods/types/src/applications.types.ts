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
import { BaseApiObject, ListRequest, ListResponse } from "./common";
import { Flatten } from "./utils";

enum ApplicationType {
  STREAM = "STREAM",
  AUTOPILOT = "AUTOPILOT"
}

enum ExpectedTextType {
  EXACT = "EXACT",
  SIMILAR = "SIMILAR"
}

/** Speech defaults of an application; voices and models are catalog ids. */
type SpeechDefaults = {
  voice?: string;
  language?: string;
  sttModel?: string;
  ttsModel?: string;
  silenceTimeoutMs?: number;
  patience?: "low" | "normal" | "high";
  /** Speech speed, 0.7 to 1.2; 0 or unset is the voice's normal pace. */
  speed?: number;
};

type AudioFormat = { codec: "pcm16" | "pcmu"; rate: number };

type AppListener = { url: string; tracks?: "inbound" | "outbound" | "both" };

type RecordingPolicy = "off" | "on";

/** An audio filter run on the caller's audio before STT (voice-session, "Audio filters"). */
type AudioFilter = { name: string; options?: Record<string, unknown> };

/** Answering-machine detection: one `amd.result` event per call. */
type AmdSettings = {
  enabled: boolean;
  /** Caller audio to classify in ms (default 4000; 500 to 15000). */
  windowMs?: number;
  /** Hang up when the verdict is voicemail, machine or ivr (default false). */
  hangupOnMachine?: boolean;
};

/** The application model (voice-session G2): a stream or an Autopilot agent. */
type SessionAppFields = {
  /** ws:// or wss:// URL AppBridge dials (Autopilot agents: the hosted Autopilot). */
  url?: string;
  /** The stream's wire protocol (default fonoster). */
  protocol?: "fonoster" | "twilio";
  speech?: SpeechDefaults;
  audio?: AudioFormat;
  fallbackAppRef?: string;
  fallbackMessage?: string;
  listeners?: AppListener[];
  /** Empty is off. */
  recording?: RecordingPolicy | "";
  /** Off when unset. */
  amd?: AmdSettings;
  /** Audio filters in order. An update replaces the whole app: leave them out and they are cleared. */
  filters?: AudioFilter[];
};

type Application = SessionAppFields & {
  ref: string;
  name: string;
  type: ApplicationType;
  /** The last characters of the signing secret; the secret itself is never read back. */
  signingSecretHint?: string;
  endpoint?: string;
  intelligence?: {
    productRef: string;
    config: Record<string, unknown>;
  };
  createdAt: Date;
  updatedAt: Date;
};

type CreateApplicationRequest = SessionAppFields & {
  name: string;
  type: ApplicationType;
  endpoint?: string;
  /** Autopilot apps: the agent (sessionAgentSchema); productRef is derived from its model. */
  intelligence?: {
    productRef?: string;
    config: Record<string, unknown>;
  };
};

type UpdateApplicationRequest = Flatten<
  BaseApiObject & Partial<CreateApplicationRequest>
>;

type ListApplicationsRequest = ListRequest;

type CreateApplicationResponse = {
  ref: string;
  /** Shown only here and on rotation. */
  signingSecret?: string;
  signingSecretHint?: string;
};

type UpdateApplicationResponse = {
  ref: string;
  /** Set only when the update generated a new secret (the app stopped being an Autopilot app). */
  signingSecret?: string;
  signingSecretHint?: string;
};

type RotateSigningSecretResponse = {
  ref: string;
  signingSecret: string;
  signingSecretHint: string;
};

type ListApplicationsResponse = ListResponse<Application>;

type EvaluateIntelligenceRequest = {
  intelligence: {
    /** Ignored: the agent's catalog id names the provider. */
    productRef?: string;
    /** A session agent with testCases. */
    config: Record<string, unknown>;
  };
};

/** Streaming event: one step result for a scenario */
type StepEvaluationResultEvent = {
  type: "stepResult";
  scenarioRef: string;
  stepResult: StepEvaluationReport;
};

/** Streaming event: scenario completed summary */
type ScenarioSummaryEvent = {
  type: "scenarioSummary";
  scenarioRef: string;
  overallPassed: boolean;
};

/** Streaming event: eval error */
type EvalErrorEvent = {
  type: "evalError";
  message: string;
};

/** Single event in the EvaluateIntelligence server stream */
type EvaluateIntelligenceEvent =
  StepEvaluationResultEvent | ScenarioSummaryEvent | EvalErrorEvent;

type ScenarioEvaluationReport = {
  scenarioRef: string;
  overallPassed: boolean;
  steps: StepEvaluationReport[];
};

type StepEvaluationReport = {
  humanInput: string;
  expectedResponse: string;
  aiResponse: string;
  evaluationType: ExpectedTextType;
  passed: boolean;
  errorMessage?: string;
  toolEvaluations?: ToolEvaluationReport[];
  /** Milliseconds from the end of the turn to the reply's first token. */
  firstTokenMs?: number;
};

type ToolEvaluationReport = {
  expectedTool: string;
  actualTool: string;
  passed: boolean;
  expectedParameters?: Record<string, unknown>;
  actualParameters?: Record<string, unknown>;
  errorMessage?: string;
};

type CreateTestTokenResponse = {
  domain: string;
  displayName: string;
  signalingServer: string;
  targetAor: string;
  username: string;
  token: string;
};

export {
  AmdSettings,
  AppListener,
  AudioFilter,
  AudioFormat,
  CreateApplicationResponse,
  UpdateApplicationResponse,
  RecordingPolicy,
  RotateSigningSecretResponse,
  SessionAppFields,
  SpeechDefaults,
  Application,
  ApplicationType,
  CreateApplicationRequest,
  CreateTestTokenResponse,
  ListApplicationsRequest,
  ListApplicationsResponse,
  UpdateApplicationRequest,
  EvaluateIntelligenceRequest,
  EvaluateIntelligenceEvent,
  ScenarioEvaluationReport,
  StepEvaluationReport,
  ToolEvaluationReport,
  ExpectedTextType
};
