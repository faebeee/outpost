import { getAuthStateQueryKey, getDashboardGetQueryKey, getSyncStatusQueryKey, useOutpostNameSet } from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useOutpostName } from "../../app/auth";
import { useT } from "../../app/i18n";
import { Banner } from "../../ui/outpost";
import { configMessages } from "./messages";

/**
 * This outpost's name (PUT /api/system/name): on the login screen, the
 * browser tab and Home, and what other outposts show for it in Sync and
 * when they find it on the network. Admins only (the Config screen is).
 */
export function NameCard() {
  const t = useT(configMessages);
  const id = useId();
  const qc = useQueryClient();
  const current = useOutpostName();
  const [name, setName] = useState(current);
  useEffect(() => setName(current), [current]);
  const set = useOutpostNameSet({
    mutation: {
      onSuccess: (r) => {
        toast(t("nameSaved", { name: r.name }));
        for (const queryKey of [getAuthStateQueryKey(), getDashboardGetQueryKey(), getSyncStatusQueryKey()]) {
          void qc.invalidateQueries({ queryKey });
        }
      },
    },
  });
  const trimmed = name.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed && trimmed !== current) set.mutate({ data: { name: trimmed } });
  };
  return (
    <article className="card">
      <div className="card-head">
        <h2 className="h2">{t("nameTitle")}</h2>
      </div>
      <form className="name-form" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor={id}>
            {t("nameLabel")}
          </label>
          <input
            id={id}
            className="input"
            value={name}
            maxLength={40}
            required
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
          <p className="help">{t("nameHelp")}</p>
        </div>
        <button type="submit" className="btn btn-primary" disabled={set.isPending || !trimmed || trimmed === current}>
          {t("nameSave")}
        </button>
      </form>
      {set.error && (
        <Banner tone="crit" title={t("didNotWork")}>
          {set.error.message}
        </Banner>
      )}
    </article>
  );
}
