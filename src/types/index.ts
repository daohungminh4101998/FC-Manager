// =====================
// Player Types
// =====================
export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';

export interface Player {
  id: string;
  name: string;
  jerseyNumber: number;
  position: Position;
  phone?: string;
  createdAt: string;
  isActive: boolean;
  /** File in the public "avatars" bucket. Changed only together with an uploaded file, so not in PlayerFormData. */
  avatarPath?: string | null;
}

export type PlayerFormData = Omit<Player, 'id' | 'createdAt' | 'isActive' | 'avatarPath'>;

// =====================
// Image Types
// =====================
export type ImageBucket = 'avatars' | 'payment-proofs';

/** What a form does to a saved image: replace it with a file, remove it (null) or leave it alone (undefined). */
export type ImageChange = File | null | undefined;

// =====================
// Match Types
// =====================
export type MatchResult = 'Win' | 'Draw' | 'Loss';

/** 'Internal': the team splits up and plays itself, so there is never a result. */
export type MatchType = 'Normal' | 'Internal';

export interface Match {
  id: string;
  type: MatchType;
  opponent: string;
  date: string;
  venue: string;
  note?: string;
  createdAt: string;
  result?: MatchResult | null;
  locationUrl?: string | null;
  highlightUrl?: string | null;
}

export type MatchFormData = Omit<Match, 'id' | 'createdAt'>;

/** The type is chosen when the match is created and never changes after that. */
export type MatchUpdateData = Omit<MatchFormData, 'type'>;

// =====================
// Attendance Types
// =====================
export type AttendanceStatus = 'present' | 'absent';

export interface AttendanceRecord {
  playerId: string;
  status: AttendanceStatus;
}

export interface Attendance {
  matchId: string;
  records: AttendanceRecord[];
  savedAt: string;
}

// =====================
// Match Performance Types
// =====================
export interface MatchPerformance {
  id: string;
  matchId: string;
  playerId: string;
  goals: number;
  assists: number;
  createdAt: string;
}

export type MatchPerformanceInput = Pick<MatchPerformance, 'playerId' | 'goals' | 'assists'>;

export interface GoalkeeperStat {
  id: string;
  matchId: string;
  playerId: string;
  goalsConceded: number;
  matchesPlayed: number;
  createdAt: string;
}

export type GoalkeeperStatInput = Pick<GoalkeeperStat, 'playerId' | 'goalsConceded' | 'matchesPlayed'>;

export interface MatchDefender {
  id: string;
  matchId: string;
  playerId: string;
  createdAt: string;
}

// =====================
// Statistics Types
// =====================
export interface PlayerStats {
  player: Player;
  matchesPlayed: number;
  matchesAbsent: number;
  totalGoals: number;
  totalAssists: number;
  totalGoalsConceded: number;
}

// =====================
// Toast / Notification Types
// =====================
export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

// =====================
// Contribution Types
// =====================
export type PaymentMethod = 'cash' | 'bank_transfer' | 'other';

export type ContributionPaymentStatus = 'unpaid' | 'partial' | 'paid' | 'exempt';

export interface Contribution {
  id: string;
  name: string;
  default_amount: number;
  due_date: string; // ISO string
  description?: string | null;
  createdAt: string;
}

export type ContributionFormData = Omit<Contribution, 'id' | 'createdAt'>;

export interface ContributionPlayer {
  id: string;
  contributionId: string;
  playerId: string;
  amountDue: number;
  amountPaid: number;
  status: ContributionPaymentStatus;
  /** Optional player details (name, jerseyNumber) when fetched with join */
  players?: {
    name: string;
    jerseyNumber: number;
  };
}

export interface ContributionTransaction {
  id: string;
  contributionPlayerId: string;
  amount: number;
  paidAt: string; // ISO string
  method: PaymentMethod;
  note?: string | null;
  /** File in the private "payment-proofs" bucket. */
  proofPath: string | null;
  createdAt: string;
}

/** The fields an admin fills in when recording a payment, and may change afterwards. */
export interface PaymentFormData {
  amount: number;
  method: PaymentMethod;
  paidAt: string; // YYYY-MM-DD
  note: string;
}

// =====================
// Auth Types
// =====================
// 'User' is legacy: the DB enum still has it (pre-existing rows may use it),
// but it can no longer be self-registered and no new logic should target it —
// such accounts fall through as read-only, same as an unauthenticated visitor.
//
// 'SuperAdmin' is the single account that manages every team and its admins; it
// belongs to no team. Everyone else belongs to exactly one.
export type Role = 'SuperAdmin' | 'Admin' | 'User' | 'Player';

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  playerId: string | null;
  /** null only for SuperAdmin */
  teamId: string | null;
  teamName: string | null;
  /** Still on a password someone else set; the app only offers changing it. */
  mustChangePassword: boolean;
}

/** What the registration form may know before the person has an account. */
export interface RegistrationInfo {
  team: Pick<Team, 'id' | 'name'>;
  players: Pick<Player, 'id' | 'name' | 'jerseyNumber'>[];
}

export type RegisterPayload = {
  role: 'Player';
  username: string;
  password: string;
  playerId: string;
  inviteCode: string;
};

/** A player's login account, as seen by the team's admin. */
export interface PlayerAccount {
  id: string;
  username: string;
  playerId: string;
}

export interface AdminAccount {
  id: string;
  username: string;
  isActive: boolean;
  createdAt: string;
}

// =====================
// Team Types
// =====================
export interface Team {
  id: string;
  name: string;
  inviteCode: string;
  isActive: boolean;
  createdAt: string;
}

export interface TeamSummary extends Team {
  playerCount: number;
  adminCount: number;
}

export type LineupPosition = "GK" | "DF" | "MF" | "FW";

export interface LineupPlayer {
  id: string;
  name: string;
  position: LineupPosition;
  rating: number;
  x: number; // % trên sân (0-100)
  y: number;
}

export const LINEUP_POSITION_COLORS: Record<LineupPosition, string> = {
  GK: "border-green-400 text-green-400",
  DF: "border-blue-400 text-blue-400",
  MF: "border-yellow-400 text-yellow-400",
  FW: "border-red-400 text-red-400",
};
