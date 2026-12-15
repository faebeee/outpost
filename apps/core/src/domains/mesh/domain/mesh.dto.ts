// The mesh domain's contract: messages and nodes of a LoRa radio running
// Meshtastic or MeshCore, plugged into the host by USB. Core keeps them
// itself (infrastructure/mesh.store.ts, MESH_DATA_DIR); not synced: other
// outposts in range hear the same mesh over the air.
import { Transform } from 'class-transformer';
import { IsString, Matches, MinLength, MaxLength, IsInt, Min } from 'class-validator';

/** The longest text accepted from a person, in characters; the radio's limit is in bytes (MeshStatus.limits). */
export const MAX_SEND_CHARS = 500;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** A conversation id: "ch:<index>" for a channel, "node:<id>" for direct messages with a node. */
export const CONVERSATION_ID = /^(ch:[0-7]|node:(![0-9a-f]{8}|[0-9a-f]{12}))$/;

export type MeshFirmware = 'meshtastic' | 'meshcore';

/** The radio core talks to. */
/** Where the radio is, as its own GPS (or the fixed position set on it) says. */
export class MeshPosition {
  latitude!: number;
  longitude!: number;
  /** unix seconds: when the fix was taken, if the radio says (Meshtastic), else when Outpost received it */
  at!: number;
}

export class MeshRadio {
  /** this radio's node id: "!a1b2c3d4" (Meshtastic) or the first 6 bytes of its public key in hex (MeshCore) */
  id!: string;
  name!: string;
  /** Meshtastic's 4-character short name, null for MeshCore */
  shortName!: string | null;
  firmware!: MeshFirmware;
  firmwareVersion!: string | null;
  /** the board, as the firmware names it */
  model!: string | null;
  /** the radio's own position, the last one it reported; null when it never reported one */
  position!: MeshPosition | null;
}

/** The size limits of one message, in UTF-8 bytes. */
export class MeshLimits {
  /** to a channel */
  channel!: number;
  /** to a single node */
  direct!: number;
}

/**
 * The radio's connection: off (the module is stopped), no-device (no radio
 * set up, or it isn't plugged in), connecting, connected, error (the port
 * opened but neither firmware answered, or it can't be opened).
 */
export class MeshStatus {
  state!: 'off' | 'no-device' | 'connecting' | 'connected' | 'error';
  /** the radio's serial device on the host (MESH_DEVICE), null when none is set up */
  device!: string | null;
  radio!: MeshRadio | null;
  /** why it isn't connected, in English */
  error!: string | null;
  limits!: MeshLimits;
  /** messages this outpost may send per minute, all accounts together */
  sendPerMinute!: number;
}

export class MeshChannel {
  /** 0 to 7 */
  index!: number;
  /** the channel's name, "" for the primary channel without one */
  name!: string;
}

/**
 * What the radio reports about itself (Meshtastic: its device metrics and
 * local stats, about every 30 minutes, and its send queue). Every field is
 * null until the radio reported it; MeshCore reports none of them yet.
 */
export class MeshRadioStats {
  /** unix seconds of the last report, null before the first */
  at!: number | null;
  uptimeSeconds!: number | null;
  /** percent; 101 means powered (no battery, or charging) */
  batteryLevel!: number | null;
  /** volts */
  voltage!: number | null;
  /** percent of the last minute the channel was busy (everyone's traffic and noise) */
  channelUtilization!: number | null;
  /** percent of the last hour this radio was sending */
  airUtilTx!: number | null;
  /** counts since the radio started */
  packetsTx!: number | null;
  packetsRx!: number | null;
  /** received but corrupt */
  packetsRxBad!: number | null;
  /** received again (heard through several relays) */
  packetsRxDupe!: number | null;
  /** passed on for others */
  packetsRelayed!: number | null;
  /** not passed on, because another relay did */
  relaysCanceled!: number | null;
  /** couldn't be sent (the queue was full) */
  packetsTxDropped!: number | null;
  /** nodes heard in the last two hours, and all it knows */
  nodesOnline!: number | null;
  nodesTotal!: number | null;
  /** dBm: the radio's measure of background noise */
  noiseFloor!: number | null;
  heapFreeBytes!: number | null;
  heapTotalBytes!: number | null;
  /** free places in its send queue, and the queue's size */
  queueFree!: number | null;
  queueMax!: number | null;
}

/** The USB link as Outpost sees it, since core started. */
export class MeshLinkStats {
  /** unix seconds the current connection started, null while not connected */
  connectedSince!: number | null;
  /** connections made (more than one: the radio was unplugged or restarted) */
  connections!: number;
  bytesIn!: number;
  bytesOut!: number;
  framesIn!: number;
  framesOut!: number;
  /** frames that came in but couldn't be read */
  framesUnreadable!: number;
  /** unix seconds of the last frame from the radio */
  lastFrameAt!: number | null;
}

/** Messages kept here: all of them, and those of the last 24 hours. */
export class MeshMessageCounts {
  received!: number;
  sent!: number;
  delivered!: number;
  failed!: number;
  received24h!: number;
  sent24h!: number;
}

/** Nodes known here, by when they were last heard. */
export class MeshNodeCounts {
  total!: number;
  heard15m!: number;
  heard1h!: number;
  heard24h!: number;
  /** with a position */
  located!: number;
}

/** A sample of how busy the channel was (kept since core started, the last 96). */
export class MeshLoadSample {
  at!: number;
  channelUtilization!: number | null;
  airUtilTx!: number | null;
}

export class MeshStats {
  state!: MeshStatus['state'];
  firmware!: MeshFirmware | null;
  /** null until the radio reported anything about itself */
  radio!: MeshRadioStats | null;
  link!: MeshLinkStats;
  messages!: MeshMessageCounts;
  nodes!: MeshNodeCounts;
  load!: MeshLoadSample[];
}

/** A node heard on the mesh. */
export class MeshNode {
  id!: string;
  name!: string;
  shortName!: string | null;
  /** unix seconds, null when never heard */
  lastHeard!: number | null;
  /** signal to noise ratio of the last packet, dB */
  snr!: number | null;
  /** hops away, null when unknown */
  hops!: number | null;
  /** percent, null when unknown (Meshtastic only) */
  battery!: number | null;
  latitude!: number | null;
  longitude!: number | null;
  /** MeshCore: chat, repeater, room or sensor; Meshtastic: the node's role, e.g. CLIENT */
  kind!: string | null;
}

/**
 * queued: waiting for its turn; sent: handed to the radio; delivered: the
 * radio heard it confirmed (an ack, or a repeat by another node on a
 * channel); failed: the radio reported an error.
 */
export type MeshMessageState = 'queued' | 'sent' | 'delivered' | 'failed';

export class MeshMessage {
  id!: number;
  /** "ch:<index>" or "node:<id>" */
  conversation!: string;
  /** the sending node's id; null for MeshCore channel messages, which carry only a name */
  from!: string | null;
  /** the sender's name as known when it arrived */
  fromName!: string;
  text!: string;
  /** unix seconds, when it arrived or was written here */
  at!: number;
  /** sent from this outpost */
  mine!: boolean;
  /** messages sent here: their state; null for received ones */
  state!: MeshMessageState | null;
  /** why it failed, in English */
  error!: string | null;
  snr!: number | null;
  hops!: number | null;
  /** admins only: the account that sent it from this outpost (never transmitted) */
  sentBy!: string | null;
}

export class MeshConversation {
  id!: string;
  kind!: 'channel' | 'direct';
  /** the channel's or the node's name */
  name!: string;
  last!: MeshMessage | null;
  /** messages newer than what the one asking has read */
  unread!: number;
}

export class MeshPage {
  /** oldest first */
  messages!: MeshMessage[];
  /** there are older ones (ask again with before = the first id) */
  more!: boolean;
}

export class MeshSendRequest {
  @IsString()
  @Matches(CONVERSATION_ID)
  conversation!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_SEND_CHARS)
  text!: string;
}

export class MeshReadRequest {
  @IsString()
  @Matches(CONVERSATION_ID)
  conversation!: string;

  /** the newest message id seen */
  @IsInt()
  @Min(0)
  upTo!: number;
}

/** Socket.IO /mesh `message`: a message arrived or one sent here changed state. */
export class MeshMessageEvent {
  message!: MeshMessage;
}

/** Socket.IO /mesh `node`: a node was heard or changed. */
export class MeshNodeEvent {
  node!: MeshNode;
}

/** Socket.IO /mesh `status`: the radio connected, disconnected or changed. */
export class MeshStatusEvent {
  status!: MeshStatus;
}
