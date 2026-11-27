import type * as s from "../worker/db/schema";

/** A planning row as the client sees it: the owning workspace is implied by the session. */
type Row<T extends { $inferSelect: object }> = Omit<T["$inferSelect"], "workspaceId">;

export type Role = "owner" | "admin" | "editor" | "viewer";
export const ROLES: Role[] = ["owner", "admin", "editor", "viewer"];

/** A member of the current workspace (or the signed-in person, as `me`). */
export interface User {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  createdAt: string;
  lastSeenAt: string | null;
  /** Membership id in the current workspace (used to change role or remove). */
  memberId?: string;
}

export interface WorkspaceRef {
  id: string;
  name: string;
  slug: string;
  role: Role;
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  status: string;
  expiresAt: string;
}
export type Workstream = Row<typeof s.workstreams>;
export type Goal = Row<typeof s.goals>;
export type KeyResult = Row<typeof s.keyResults>;
export type KrCheckin = Row<typeof s.krCheckins>;
export type Initiative = Row<typeof s.initiatives>;
export type InitiativeGoal = Row<typeof s.initiativeGoals>;
export type WorkItem = Row<typeof s.workItems>;
export type Dependency = Row<typeof s.dependencies>;
export type Milestone = Row<typeof s.milestones>;
export type Baseline = Row<typeof s.baselines>;
export type Resource = Row<typeof s.resources>;
export type Allocation = Row<typeof s.allocations>;
export type Idea = Row<typeof s.ideas>;
export type IdeaVote = Row<typeof s.ideaVotes>;
export type BrainstormSession = Row<typeof s.brainstormSessions>;
export type BrainstormNote = Row<typeof s.brainstormNotes>;
export type Scorecard = Row<typeof s.scorecards>;
export type ScoreCriterion = Scorecard["criteria"][number];
export type StatusReport = Row<typeof s.statusReports>;
export type Risk = Row<typeof s.risks>;
export type Facility = Row<typeof s.facilities>;
export type FacilityBlackout = Row<typeof s.facilityBlackouts>;
export type Comment = Row<typeof s.comments>;
export type Activity = Row<typeof s.activity>;

export type Health = "on_track" | "at_risk" | "off_track";
export type InitiativeStatus = "proposed" | "planned" | "in_progress" | "on_hold" | "done" | "cancelled";

export interface HealthThresholds {
  /** variance (progress pts minus elapsed pts) below this is at risk */
  atRiskBelow: number;
  /** variance below this is off track */
  offTrackBelow: number;
  /** plan is off track when more than this share of weight is off track */
  planOffShare: number;
  /** plan is at risk when more than this share of weight is at risk or off track */
  planRiskShare: number;
}

/**
 * A kind of work. "build" phases are the core delivery work; "facility" phases need time in a
 * shared facility (a lab, test environment, site...) and are checked against its capacity.
 */
export interface PhaseType {
  key: string;
  label: string;
  color: string;
  kind: "build" | "facility";
}

export interface AppSettings {
  orgName: string;
  fiscalYearStartMonth: number; // 1..12
  thresholds: HealthThresholds;
  defaultScorecardId: number | null;
  currency: string;
  phases: PhaseType[];
  /** What the end of build work is called, e.g. "Code complete". */
  buildCompleteLabel: string;
  /** What facilities are called, e.g. Lab / Labs. */
  facilityLabel: { singular: string; plural: string };
}

export const DEFAULT_PHASES: PhaseType[] = [
  { key: "build", label: "Build", color: "#5B6B7A", kind: "build" },
  { key: "testing", label: "Testing", color: "#8A6FB0", kind: "facility" },
  { key: "training", label: "Training", color: "#C08A2E", kind: "facility" },
  { key: "rollout", label: "Rollout", color: "#3F8A7A", kind: "facility" },
];

export const DEFAULT_SETTINGS: AppSettings = {
  orgName: "Technology",
  fiscalYearStartMonth: 1,
  thresholds: { atRiskBelow: -10, offTrackBelow: -25, planOffShare: 0.25, planRiskShare: 0.2 },
  defaultScorecardId: null,
  currency: "USD",
  phases: DEFAULT_PHASES,
  buildCompleteLabel: "Build complete",
  facilityLabel: { singular: "Facility", plural: "Facilities" },
};

/** Everything the client needs, loaded in one round trip. */
export interface Dataset {
  /** true when the server runs in read-only demo mode (no database) */
  demo?: boolean;
  me: User;
  settings: AppSettings;
  /** The workspace this dataset belongs to. */
  workspace: { id: string; name: string; slug: string };
  /** Every workspace the signed-in person belongs to (for the switcher). */
  workspaces: WorkspaceRef[];
  /** Members of the current workspace. */
  users: User[];
  /** Pending invitations (visible to owners and admins). */
  invitations: Invite[];
  workstreams: Workstream[];
  goals: Goal[];
  keyResults: KeyResult[];
  krCheckins: KrCheckin[];
  initiatives: Initiative[];
  initiativeGoals: InitiativeGoal[];
  workItems: WorkItem[];
  dependencies: Dependency[];
  milestones: Milestone[];
  baselines: Baseline[];
  resources: Resource[];
  allocations: Allocation[];
  ideas: Idea[];
  ideaVotes: IdeaVote[];
  brainstormSessions: BrainstormSession[];
  brainstormNotes: BrainstormNote[];
  scorecards: Scorecard[];
  statusReports: StatusReport[];
  risks: Risk[];
  facilities: Facility[];
  facilityBlackouts: FacilityBlackout[];
}

export type CollectionKey = Exclude<keyof Dataset, "me" | "settings" | "demo" | "workspace" | "workspaces" | "users" | "invitations">;
