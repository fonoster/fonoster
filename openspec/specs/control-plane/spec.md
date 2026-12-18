# control-plane Specification

## Purpose
The apiserver as a stateless control plane and how it places and controls calls on Roomr nodes.

## Requirements

### Requirement: AppBridge is its own TypeScript deployable

AppBridge SHALL run as its own deployable, written in TypeScript, scaled
independently of the apiserver and the Roomr node. It SHALL host the STT, TTS and audio-filter
code that the apiserver runs today, and the apiserver MUST NOT run any of it. AppBridge SHALL
serve the Roomr node's control stream (`Session.Connect`, media-control) behind one stable session
endpoint (a Kubernetes Service in Helm, a service name in Compose), which the Roomr node is
configured with; the node opens one connection per call, so the endpoint spreads calls across
replicas.

#### Scenario: Scaling AppBridge replicas alone
- **WHEN** an operator raises AppBridge replica count from 2 to 4 and leaves the apiserver and Roomr nodes unchanged
- **THEN** new sessions are spread across 4 AppBridge replicas
- **AND** no apiserver or Roomr node restarts

#### Scenario: No speech in the apiserver
- **WHEN** a call with STT, TTS and an audio filter runs end to end
- **THEN** no STT, TTS or filter request originates from an apiserver process

#### Scenario: Calls spread through the session endpoint
- **WHEN** 100 inbound calls arrive while 4 AppBridge replicas sit behind the session endpoint
- **THEN** the Roomr node opens 100 control streams and more than one replica receives them

### Requirement: The apiserver is a stateless control plane

The apiserver SHALL run as N interchangeable replicas that hold no per-call state. It SHALL serve
the management gRPC API with the same services and messages as today, Identity,
`GetCapabilities`, call creation and workspace webhook dispatch. It MUST NOT connect to Asterisk
ARI, terminate AudioSocket or carry call audio. A call's status events SHALL travel on NATS
subjects keyed by the call, published by the components that observe them: the replica placing
the call publishes `TRYING` and placement failures on `calls.<callRef>.events`, and the Roomr node
publishes the call's events (`call.ringing`, `call.answered`, `call.ended`) on
`roomr.events.<call_ref>` (media-control "Events on NATS are keyed by call with sequence numbers
and metadata"), so `TrackCall` on any replica follows any call.

#### Scenario: Any replica serves any request
- **WHEN** a call is created through replica A and `TrackCall` for it is opened through replica B
- **THEN** replica B streams the call's statuses from `calls.<callRef>.events` and `roomr.events.<call_ref>` until the call ends

#### Scenario: Management API unchanged
- **WHEN** an existing SDK client lists numbers, creates an app and creates a call
- **THEN** every request succeeds with the same request and response messages as before the rebuild

#### Scenario: Losing a replica
- **WHEN** one of three apiserver replicas is killed during active calls
- **THEN** no active call ends and the remaining replicas serve every management request

#### Scenario: TrackCall always ends
- **WHEN** a TrackCall stream is open and its client goes away, a second TrackCall opens for the same call, the call's Roomr node misses 3 heartbeats (or says `node.down`), no node takes the call within 30 s, or no final status comes within the maximum call duration
- **THEN** the replica forgets the first case's stream, serves both streams in the second, and ends the stream with `FAILED` in the others

#### Scenario: Call status survives the placing replica
- **WHEN** the replica that placed a call is killed while the call rings, and `TrackCall` for the call runs on another replica
- **THEN** that `TrackCall` still receives `ANSWER` when the callee answers, and ends when the node publishes `call.ended` on `roomr.events.<call_ref>`

#### Scenario: TrackCall says why an unanswered call ended
- **WHEN** the node publishes `call.ended` with `answered: false` for a tracked call
- **THEN** the final status carries `hangup_cause`, the `CallStatus` that `GetCall` and `ListCalls` report for the same call (its cause: `busy` `USER_BUSY`, `no_answer` `NO_ANSWER`, `rejected` `CALL_REJECTED`; any other cause `SERVICE_UNAVAILABLE`)

#### Scenario: TrackCall says why it failed a call itself
- **WHEN** `TrackCall` ends a stream `FAILED` itself (placement failed, no node took the call, the node missed its heartbeats, or no final status in time)
- **THEN** that status carries `hangup_cause` `SERVICE_UNAVAILABLE`

### Requirement: Call creation picks the least-loaded Roomr node

When creating an outbound call the control plane SHALL choose, from the Roomr node heartbeats
(media-control), an eligible node in the target cell: heartbeat younger than 6 seconds (a node
that stopped heartbeating or said `node.down` is not eligible), `rooms < max_rooms`, in the
call's region. It SHALL score each eligible node as
`1 - rooms / max_rooms` and SHALL call `CreateCall` on the highest-scoring node with the callee,
the carrier proxy and the pass-through headers the proxy routes on (`X-DOD-Number`). When the node
answers `RESOURCE_EXHAUSTED` or `UNAVAILABLE` the control plane SHALL try the next eligible node,
up to 3 nodes in all, and SHALL fail the API request synchronously with a capacity error when none
accepts or none is eligible. It SHALL move to another node only on `RESOURCE_EXHAUSTED` or
`UNAVAILABLE`; on an ambiguous outcome (deadline exceeded, connection lost after sending) it SHALL
retry `CreateCall` on the same node with the same `call_ref` and parameters, and SHALL NOT dial the
call on another node.

#### Scenario: Least-loaded node chosen
- **WHEN** heartbeats show node A with 40 rooms of 200, node B with 12 of 200 and node C whose heartbeats stopped
- **THEN** `CreateCall` is sent to node B

#### Scenario: Node at its limit skipped
- **WHEN** node A reports `rooms` equal to `max_rooms` and node B, with more rooms but a higher limit, is below its limit
- **THEN** the call is placed on node B

#### Scenario: A full node sends the call to the next one
- **WHEN** the highest-scoring node's last heartbeat showed room but it answers `CreateCall` with `RESOURCE_EXHAUSTED`
- **THEN** the control plane calls `CreateCall` on the next node and the API caller sees one successful call

#### Scenario: No capacity
- **WHEN** every Roomr node in the cell has stopped heartbeating or is at its limit
- **THEN** call creation fails with a capacity error before the API request returns and no INVITE is sent

#### Scenario: Capacity error is synchronous
- **WHEN** a client calls `CreateCall` and no Roomr node is eligible
- **THEN** `CreateCall` fails with `RESOURCE_EXHAUSTED` instead of returning a ref whose `TrackCall` reports `FAILED` later

#### Scenario: At most three nodes tried
- **WHEN** four eligible nodes each answer `CreateCall` with `RESOURCE_EXHAUSTED`
- **THEN** the API request fails with `RESOURCE_EXHAUSTED` after three of them were asked, and the fourth gets no `CreateCall`

#### Scenario: Timeout retried on the same node
- **WHEN** `CreateCall` on node B times out
- **THEN** the control plane repeats `CreateCall` with the same `call_ref` on node B, never on another node
- **AND** the callee receives one INVITE

### Requirement: Calls leave only by the workspace's own numbers

CreateCall SHALL accept `from` only as an E.164 number that is one of the caller's workspace's
Numbers, because `from` travels as `X-Dod-Number` and picks the trunk the call leaves by. `to` SHALL
be an E.164 number, a SIP user or a `sip:`/`sips:` URI without parameters. A malformed `from` or
`to` SHALL fail with `INVALID_ARGUMENT`; a `from` that is not one of the workspace's Numbers (another
workspace's or none) SHALL fail with `PERMISSION_DENIED`, before any Roomr node is asked.

#### Scenario: Another workspace's number
- **WHEN** workspace A calls CreateCall with `from` set to a Number of workspace B
- **THEN** the call fails with `PERMISSION_DENIED` and no room is created

#### Scenario: Own number
- **WHEN** workspace A calls CreateCall with `from` set to one of its Numbers
- **THEN** the call is placed with that number as `X-Dod-Number`

#### Scenario: Header injection in a party
- **WHEN** `from` or `to` contains CR or LF
- **THEN** the call fails with `INVALID_ARGUMENT`

### Requirement: SIP resources reference only their own workspace

Creating or updating an agent, trunk, number or domain SHALL check that every resource it references
(`domainRef`, `credentialsRef`, `accessControlListRef`, `inboundCredentialsRef`,
`outboundCredentialsRef`, `trunkRef`, each egress policy's `numberRef`) belongs to the caller's
workspace. A reference to another workspace's resource SHALL fail with `INVALID_ARGUMENT`, reported
like a missing one. Reading, updating or deleting a number or ACL of another workspace SHALL fail
with `NOT_FOUND`, as for every other resource (management-api). Routr has no notion of workspaces;
the apiserver enforces this.

#### Scenario: Trunk with another workspace's credentials
- **WHEN** workspace A creates a trunk whose `outboundCredentialsRef` names workspace B's credentials
- **THEN** the request fails with `INVALID_ARGUMENT` and Routr is not asked to create it

#### Scenario: Agent in another workspace's domain
- **WHEN** workspace A creates or updates an agent with `domainRef` naming workspace B's domain
- **THEN** the request fails with `INVALID_ARGUMENT`

### Requirement: NATS carries everything internal except audio

Internal events, capacity reports, the session registry and webhook dispatch SHALL use NATS: media
node heartbeats and call events as published messages (media-control), events on JetStream with
queue groups, the session registry as a JetStream KV bucket written by the control plane (the
Roomr node writes nothing to it and uses core NATS only), and webhook dispatch as a JetStream
consumer. Media commands SHALL NOT travel over NATS: the control plane calls `Roomr` over
gRPC and AppBridge speaks the per-call control stream. Call audio MUST NOT travel over NATS.

#### Scenario: Events processed once
- **WHEN** three apiserver replicas consume `call.ended` events through one queue group
- **THEN** each event is processed by exactly one replica
- **AND** exactly one `call.ended` webhook is attempted per subscribed workspace

#### Scenario: Registry survives a replica restart
- **WHEN** an apiserver replica restarts during 50 active calls
- **THEN** all 50 entries are still present in the session registry with their node and room refs

#### Scenario: No commands on the bus
- **WHEN** an outbound call is placed and later hung up through the API
- **THEN** `CreateCall` and `EndCall` reach the node over gRPC and no command message is published on NATS

#### Scenario: No audio on the bus
- **WHEN** a call runs for one minute
- **THEN** no NATS message carries audio samples

### Requirement: Outbound calls are registered before they are placed

The control plane SHALL write the call's `placements.<callRef>` entry (`call_ref` → `node_ref`) to
the session registry before it calls `CreateCall`, and SHALL update it when it moves to another node. A sweep SHALL
remove an entry, and close its call record with `FAILED`, when the entry's node is down (no
heartbeat for 6 s, or `node.down`) or the node answers `NOT_FOUND` for the call, so a replica that
crashes between the write and the RPC leaves nothing behind.

#### Scenario: Entry written first
- **WHEN** an outbound call is placed
- **THEN** the registry holds `placements.<callRef>` with the `node_ref` before the node receives `CreateCall`

#### Scenario: Replica crashes mid-call creation
- **WHEN** a replica writes the entry and is killed before `CreateCall` reaches the node
- **THEN** a sweep on another replica removes the entry and the call record ends `FAILED`

### Requirement: NATS outages are best effort

While NATS is unreachable live calls SHALL keep running, and events published during the outage
MAY be lost. The control plane SHALL NOT replay or reconstruct lost events; the existing sweeps
(node down, maximum duration) SHALL close the call records and registry entries
those events would have closed once NATS returns.

#### Scenario: call.ended lost
- **WHEN** a call ends while NATS is unreachable and NATS then returns
- **THEN** a sweep closes the call's record and removes its registry entry
- **AND** no active call was ended by the outage

### Requirement: AppBridge drains on SIGTERM

AppBridge SHALL serve the standard gRPC health service (`grpc.health.v1.Health`) on its `Session`
port, `SERVING` while it accepts calls, and SHALL publish no heartbeat and keep no membership
entry in the session registry. On SIGTERM a replica SHALL report `NOT_SERVING`, SHALL keep its
open control streams and app sockets until they end or the configured maximum wait (default 1 h)
passes, then exit. Its `Session` gRPC server SHALL NOT set a maximum connection age.

#### Scenario: Health check
- **WHEN** a running replica's health check is called
- **THEN** it reports `SERVING`, and no `appbridge.heartbeat` message or `appbridges.*` registry entry exists

#### Scenario: Live sessions survive SIGTERM
- **WHEN** an AppBridge replica with 5 live sessions receives SIGTERM
- **THEN** its readiness fails, new calls land on other replicas and the 5 sessions run until they end

#### Scenario: Maximum wait reached
- **WHEN** a short maximum wait passes while a draining replica still has a session
- **THEN** the replica ends the session and exits

### Requirement: Unanswered outbound calls are recorded as failed

An outbound call that ends before the callee answers reaches no AppBridge. The control plane SHALL
read the Roomr node's unanswered `call.ended` for the calls it placed and, once per call, SHALL have
the region's record writer seal the call's minimal record in the app's workspace and SHALL send
`call.failed` with the node's cause as the reason.

#### Scenario: Outbound call ends before the answer
- **WHEN** an outbound call to app `A` of workspace `W` ends unanswered with cause `busy`
- **THEN** the region's record writer is asked once to seal the call's record for `W`, with the
  entries `call.started`, `call.progress` and `call.failed` (`reason: "busy"`)
- **AND** `call.failed` with `reason: "busy"` is sent to the fan-out once

#### Scenario: An answered call is AppBridge's
- **WHEN** an outbound call is answered and later ends
- **THEN** the control plane writes no failed record and sends no `call.failed` for it

### Requirement: Calls can be ended through the API

`EndCall(ref)` SHALL end a live call of the caller's workspace with Roomr's `EndCall` on the call's
node: CANCEL while it rings, BYE once answered, cause `removed`. A call is the workspace's when its
session registry entry `calls.<ref>` names the workspace, or when a node event of the call names an
app of the workspace in `metadata.app_ref`. A call that already has a record for the workspace
SHALL answer OK and send nothing. Another workspace's call and an unknown call SHALL get the same
`NOT_FOUND` `Call not found: <ref>`, and no `EndCall` SHALL reach a node for either. A node that
answers `NOT_FOUND` SHALL count as ended; a node that fails otherwise, or has no known address,
SHALL answer `UNAVAILABLE`.

#### Scenario: A ringing call of the workspace
- **WHEN** an outbound call for an app of workspace `A` rings and `A` calls `EndCall` with its ref
- **THEN** the answer is empty
- **AND** the call's node ends the call and publishes `call.ended` with cause `removed`

#### Scenario: Another workspace's call
- **WHEN** an outbound call for an app of workspace `A` rings and workspace `B` calls `EndCall` with its ref
- **THEN** the answer is `NOT_FOUND` `Call not found: <ref>`
- **AND** no `EndCall` reaches the node and the call keeps ringing
