import { useEffect, useState } from "react";
import { ChevronRight, Mail, Trash2, UserPlus, X } from "lucide-react";
import { initials } from "@/lib/field/account-menu";
import { decideRequest, inviteMember, personRecent, removeAccess, setMemberRole } from "@/lib/field/server";
import {
  activeToday,
  activityLine,
  avatarColor,
  memberChip,
  personEmailLine,
  requestWhen,
  ROLE_LINES,
  sentLine,
  type PersonActivity,
} from "@/lib/field/people";
import type { BookRole } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { Confirm } from "./panels";
import { useBackLayer } from "./use-back";
import { tx } from "@/i18n/runtime";


type Member = { user_id: string; role: string; display_name: string; email: string };
type Invite = { email: string; role: string; created_at?: string };
type RequestRow = { user_id: string; display_name: string; email: string; created_at: string };

function Avatar({ id, name, large }: { id: string; name: string; large?: boolean }) {
  return (
    <span className={large ? "pp-avatar is-lg" : "pp-avatar"} style={{ background: avatarColor(id) }}>
      {initials(name || id)}
    </span>
  );
}

function RoleList({ value, onChange }: { value: string; onChange: (role: BookRole) => void }) {
  return (
    <div className="am-card pp-roles">
      {ROLE_LINES.map((row) => (
        <button key={row.id} type="button" className="pp-role" aria-pressed={value === row.id} onClick={() => onChange(row.id)}>
          <i />
          <span><b>{row.label}</b><small>{row.line}</small></span>
        </button>
      ))}
    </div>
  );
}

export function PeopleScreen({
  admin,
  members,
  invites,
  requests,
  lastActive,
  ownerId,
  userId,
  onBack,
  onOpenPerson,
  onRefreshPeople,
}: {
  admin: boolean;
  members: Member[];
  invites: Invite[];
  requests?: RequestRow[];
  lastActive?: Record<string, PersonActivity>;
  ownerId?: string | null;
  userId?: string;
  onBack: () => void;
  onOpenPerson: (userId: string) => void;
  onRefreshPeople: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<BookRole>("editor");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const pending = admin ? (requests ?? []) : [];
  useBackLayer("pop", open, () => setOpen(false));
  const add = () => {
    inviteMember({ data: { email, role } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else {
        setEmail("");
        setOpen(false);
        setNote("");
        onRefreshPeople();
      }
    });
  };
  const cancelInvite = (address: string) => {
    removeAccess({ data: { email: address } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const decide = (user: string, approve: boolean) => {
    decideRequest({ data: { userId: user, approve } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const roleName = ROLE_LINES.find((row) => row.id === role)?.label ?? tx("Editor");
  return (
    <section className="fx-page am-page" aria-label={tx("People")}>
      <header className="fx-bar">
        <button type="button" className="fx-back am-back" aria-label={tx("Back")} onClick={onBack}>{tx("‹ Data")}</button>
        <h1>{tx("People")}</h1>
      </header>
      <div className="fx-body">
        {pending.map((request) => {
          const name = request.display_name || request.email || tx("Person");
          const when = requestWhen(request.created_at);
          return (
            <article key={request.user_id} className="am-card pp-ask">
              <div className="pp-person">
                <Avatar id={request.user_id} name={name} />
                <span className="pp-who">
                  <b>{name}</b>
                  <span className="pp-sub">{when ? tx("Wants editor · {when}", { when }) : tx("Wants editor")}</span>
                </span>
                <span className="am-chip is-quiet">{tx("Viewer")}</span>
              </div>
              <div className="pp-actions">
                <button type="button" className="pp-decline" onClick={() => decide(request.user_id, false)}>{tx("Decline")}</button>
                <button type="button" className="pp-approve" onClick={() => decide(request.user_id, true)}>{tx("Approve")}</button>
              </div>
            </article>
          );
        })}
        {admin ? (
          <button type="button" className="pp-invite" onClick={() => { setNote(""); setOpen(true); }}>
            <UserPlus size={18} /> {tx("Invite")}
          </button>
        ) : null}
        <div className="am-card">
          {members.map((member) => {
            const name = member.display_name || member.email || tx("Person");
            const mail = personEmailLine(name, member.email);
            const line = activityLine(lastActive?.[member.user_id]);
            const owner = !!ownerId && member.user_id === ownerId;
            const body = (
              <>
                <Avatar id={member.user_id} name={name} />
                <span className="pp-who">
                  <b>{name}{member.user_id === userId ? <small className="pp-you">{tx("You")}</small> : null}</b>
                  {mail ? <span className="pp-sub">{mail}</span> : null}
                  {line ? <span className="pp-sub">{line}</span> : null}
                </span>
                <span className={owner ? "am-chip" : "am-chip is-quiet"}>{memberChip(owner, member.role)}</span>
                {admin ? <ChevronRight size={16} /> : null}
              </>
            );
            return admin ? (
              <button key={member.user_id} type="button" className="pp-person" onClick={() => onOpenPerson(member.user_id)}>
                {body}
              </button>
            ) : (
              <div key={member.user_id} className="pp-person">{body}</div>
            );
          })}
        </div>
        {admin && invites.length > 0 ? (
          <>
            <p className="am-k">{tx("Waiting to sign in")}</p>
            <div className="am-card">
              {invites.map((invite) => (
                <div key={invite.email} className="pp-person">
                  <span className="pp-avatar is-mail" aria-hidden="true"><Mail size={16} /></span>
                  <span className="pp-who">
                    <b>{invite.email}</b>
                    <span className="pp-sub">{sentLine(invite.created_at)}</span>
                  </span>
                  <span className="am-chip is-quiet">{memberChip(false, invite.role)}</span>
                  <button type="button" className="pp-x" aria-label={`Cancel ${invite.email}`} onClick={() => cancelInvite(invite.email)}><X size={16} /></button>
                </div>
              ))}
            </div>
          </>
        ) : null}
        {note ? <p className="pp-note">{note}</p> : null}
      </div>
      {open ? (
        <div className="pp-scrim" onClick={() => setOpen(false)} role="presentation">
          <div className="pp-sheet" role="dialog" aria-label={tx("Invite")} onClick={(event) => event.stopPropagation()}>
            <span className="am-grab" aria-hidden="true" />
            <header className="pp-sheet-head">
              <h2>{tx("Invite")}</h2>
              <button type="button" className="pp-x" aria-label={tx("Close")} onClick={() => setOpen(false)}><X size={18} /></button>
            </header>
            <RoleList value={role} onChange={setRole} />
            <label className="pp-email">
              <input aria-label={tx("Email")} inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <p className="pp-hint">{roleName} {tx("starts when they sign in with this email.")}</p>
            <button type="button" className="pp-add" disabled={!email.includes("@")} onClick={add}>{tx("Add")}</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function PersonScreen({
  userId,
  members,
  ownerId,
  selfId,
  lastActive,
  onBack,
  onRefreshPeople,
}: {
  userId: string;
  members: Member[];
  ownerId?: string | null;
  selfId?: string;
  lastActive?: Record<string, PersonActivity>;
  onBack: () => void;
  onRefreshPeople: () => void;
}) {
  const member = members.find((item) => item.user_id === userId);
  const name = member?.display_name || member?.email || tx("Person");
  const mail = personEmailLine(name, member?.email);
  const owner = !!ownerId && userId === ownerId;
  const self = !!selfId && userId === selfId;
  const activity = lastActive?.[userId];
  const [role, setRole] = useState<BookRole>((member?.role === "admin" || member?.role === "editor" || member?.role === "viewer") ? member.role : "viewer");
  const [rows, setRows] = useState<{ summary: string; created_at: string }[]>([]);
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    let dead = false;
    personRecent({ data: { userId } }).then((result) => {
      if (!dead && result.ok) setRows(result.rows.filter((row) => row.summary));
    }).catch(() => {
      if (!dead) setRows([]);
    });
    return () => { dead = true; };
  }, [userId]);
  const saveRole = (next: BookRole) => {
    setRole(next);
    setMemberRole({ data: { userId, role: next } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else onRefreshPeople();
    });
  };
  const remove = () => {
    setAsk(false);
    removeAccess({ data: { userId } }).then((result) => {
      if (!result.ok) setNote(result.reason ?? "Not saved");
      else {
        onRefreshPeople();
        onBack();
      }
    });
  };
  return (
    <section className="fx-page am-page" aria-label={name}>
      <header className="fx-bar">
        <button type="button" className="fx-back am-back" aria-label={tx("Back")} onClick={onBack}>{tx("‹ People")}</button>
      </header>
      <div className="fx-body">
        <div className="pp-hero">
          <Avatar id={userId} name={name} large />
          <div>
            <h2>{name}</h2>
            {mail ? <p>{mail}</p> : null}
            {activeToday(activity) ? <p className="pp-live">{tx("Active today")}</p> : null}
          </div>
        </div>
        {owner ? null : (
          <>
            <p className="am-k">{tx("Role")}</p>
            <RoleList value={role} onChange={saveRole} />
          </>
        )}
        {rows.length > 0 ? (
          <>
            <p className="am-k">{tx("Recent")}</p>
            <div className="am-card">
              {rows.map((row) => (
                <p key={`${row.created_at}-${row.summary}`} className="pp-recent">
                  <span>{row.summary}</span>
                  <em>{formatDay(row.created_at.slice(0, 10))}</em>
                </p>
              ))}
            </div>
          </>
        ) : null}
        {owner || self ? null : (
          <button type="button" className="pp-remove" onClick={() => setAsk(true)}>
            <Trash2 size={16} /> {tx("Remove access")}
          </button>
        )}
        {note ? <p className="pp-note">{note}</p> : null}
      </div>
      {ask ? (
        <Confirm
          title={tx("Remove access?")}
          body={tx("They lose this farm. Their past work keeps their name.")}
          confirm="Remove"
          onCancel={() => setAsk(false)}
          onConfirm={remove}
        />
      ) : null}
    </section>
  );
}
