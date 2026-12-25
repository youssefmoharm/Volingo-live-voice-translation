import {
  callModeOf,
  type CallMode,
  type Language,
  type Participant,
  type ServerMessage,
} from '@volingo/shared';

export interface Sender {
  send(msg: ServerMessage): void;
}

export interface Member {
  clientId: string;
  participant: Participant;
  conn: Sender | null;
  /** null until the member answers the AI-translation disclosure. */
  consent: boolean | null;
  /** Keeps this speaker's translations in the order they were spoken. */
  deliveryChain: Promise<void>;
  graceTimer: NodeJS.Timeout | null;
  /** Consent to a call summary: null until asked. */
  summaryConsent?: boolean | null;
}

export const MAX_MEMBERS = 2;

/** Sentences kept as translation context. In memory only, gone when the call ends. */
export const CONTEXT_TURNS = 6;

/** Most sentences kept for a summary (in memory, only with both consents). */
export const MAX_TRANSCRIPT = 400;

export interface TranscriptLine {
  language: Language;
  original: string;
  translation: string;
}

export interface Turn {
  speakerId: string;
  original: string;
  translation: string;
}

export class Room {
  readonly id: string;
  readonly members: Member[] = [];
  readonly history: Turn[] = [];
  /** Full transcript, kept only while both people consent to a summary. */
  transcript: TranscriptLine[] = [];
  /** When both people first accepted (Date.now()), for a rejoining phone's call timer. */
  liveSince: number | null = null;

  /** Both people agreed to a summary. */
  get summaryOn(): boolean {
    return (
      this.members.length === MAX_MEMBERS && this.members.every((m) => m.summaryConsent === true)
    );
  }

  keepForSummary(line: TranscriptLine): void {
    if (!this.summaryOn) return;
    this.transcript.push(line);
    if (this.transcript.length > MAX_TRANSCRIPT) this.transcript.shift();
  }

  remember(turn: Turn): void {
    this.history.push(turn);
    if (this.history.length > CONTEXT_TURNS) this.history.shift();
  }

  constructor(id: string) {
    this.id = id;
  }

  find(clientId: string): Member | undefined {
    return this.members.find((m) => m.clientId === clientId);
  }

  other(member: Member): Member | undefined {
    return this.members.find((m) => m !== member);
  }

  get mode(): CallMode {
    return callModeOf(...this.members.map((m) => m.participant));
  }

  bothConsented(): boolean {
    return this.members.length === MAX_MEMBERS && this.members.every((m) => m.consent === true);
  }
}

/** In-memory rooms. A room disappears when its last member leaves. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  get(id: string): Room | undefined {
    return this.rooms.get(id);
  }

  getOrCreate(id: string): Room {
    let room = this.rooms.get(id);
    if (!room) {
      room = new Room(id);
      this.rooms.set(id, room);
    }
    return room;
  }

  remove(room: Room, member: Member): void {
    const i = room.members.indexOf(member);
    if (i !== -1) room.members.splice(i, 1);
    if (member.graceTimer) clearTimeout(member.graceTimer);
    // Someone left for good (a dropped phone keeps its seat during the grace
    // period and never gets here): the call's text is forgotten now.
    room.transcript = [];
    room.history.splice(0);
    room.liveSince = null;
    for (const m of room.members) m.summaryConsent = null;
    if (room.members.length === 0) this.rooms.delete(room.id);
  }

  get size(): number {
    return this.rooms.size;
  }
}
