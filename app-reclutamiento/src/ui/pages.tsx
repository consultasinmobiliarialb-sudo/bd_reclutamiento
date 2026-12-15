import { formatArgentinaMoment, formatDay } from "../argentina-time";
import { type AppUser, can } from "../auth";
import { type Cohort, COHORT_NAME_MAX } from "../cohorts";
import type { Environment } from "../env";
import { ANSWER_FIELDS, type Lead } from "../leads";
import type { KnownForm, SyncRun, SyncTrigger } from "../sync";
import { Layout } from "./layout";
import { messages } from "./messages";
import { PATHS } from "./paths";

export interface SyncStatusNotice {
  lastGood: SyncRun | null;
  lastFailed: SyncRun | null;
  staleCohort: { name: string; days: number } | null;
}

interface PageProps {
  user: AppUser;
  environment: Environment;
}

function Navigation() {
  return (
    <nav aria-label={messages.title}>
      <a class="btn btn-quiet btn-small" href={PATHS.leads}>
        {messages.navLeads}
      </a>{" "}
      <a class="btn btn-quiet btn-small" href={PATHS.cohorts}>
        {messages.navCohorts}
      </a>{" "}
      <a class="btn btn-quiet btn-small" href={PATHS.sync}>
        {messages.navSync}
      </a>
    </nav>
  );
}

function StatusNotices(props: { status: SyncStatusNotice }) {
  const { lastGood, lastFailed, staleCohort } = props.status;
  return (
    <>
      <p class="hint">
        {lastGood ? messages.lastSync(formatArgentinaMoment(lastGood.finishedAt)) : messages.neverSynced}
      </p>
      {lastFailed && (
        <div class="notice notice-danger" role="alert">
          {messages.lastSyncFailed(lastFailed.detail)}
        </div>
      )}
      {staleCohort && (
        <div class="notice notice-warning" role="status">
          {messages.staleCohort(staleCohort.name, staleCohort.days)}
        </div>
      )}
    </>
  );
}

function LeadFilters(props: {
  cohorts: Cohort[];
  cohorte: string | null;
  search: string | null;
  csvHref: string | null;
}) {
  return (
    <form method="get" action={PATHS.leads}>
      <div class="field">
        <label class="field-label" for="cohorte">
          {messages.filterCohort}
        </label>
        <select id="cohorte" name="cohorte">
          <option value="">{messages.filterAllCohorts}</option>
          {props.cohorts.map((cohort) => (
            <option value={cohort.name} selected={cohort.name === props.cohorte}>
              {cohort.name}
            </option>
          ))}
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="q">
          {messages.filterSearch}
        </label>
        <input id="q" type="search" name="q" value={props.search ?? undefined} />
      </div>
      <button type="submit" class="btn">
        {messages.filterApply}
      </button>{" "}
      {props.csvHref && (
        <a class="btn btn-outline" href={props.csvHref}>
          {messages.exportCsv}
        </a>
      )}
    </form>
  );
}

function LeadRow(props: { lead: Lead }) {
  const { lead } = props;
  const answered = ANSWER_FIELDS.filter((field) => lead.answers[field] !== undefined);
  return (
    <tr>
      <td>{formatArgentinaMoment(lead.createdAt)}</td>
      <td>
        <details>
          <summary>{lead.answers.nombre ?? lead.leadId}</summary>
          <dl>
            {answered.map((field) => (
              <>
                <dt>{field}</dt>
                <dd>{lead.answers[field]}</dd>
              </>
            ))}
          </dl>
        </details>
      </td>
      <td>{lead.answers.telefono}</td>
      <td>{lead.answers.email}</td>
      <td>{lead.answers.localidad}</td>
      <td>{lead.cohorte ?? messages.noCohort}</td>
      <td>{lead.formName}</td>
      <td>{lead.estado}</td>
    </tr>
  );
}

export function LeadsPage(
  props: PageProps & {
    leads: Lead[];
    total: number;
    cohorts: Cohort[];
    filter: { cohorte: string | null; search: string | null };
    status: SyncStatusNotice;
  },
) {
  const { user, environment, leads, filter } = props;
  const query = new URLSearchParams();
  if (filter.cohorte !== null) query.set("cohorte", filter.cohorte);
  if (filter.search !== null) query.set("q", filter.search);
  const csvHref = can(user, "postulantes.exportar") ? `${PATHS.leadsCsv}?${query.toString()}` : null;
  return (
    <Layout environment={environment} user={user} title={messages.leadsHeading}>
      <Navigation />
      <h1 class="page-title">{messages.leadsHeading}</h1>
      <StatusNotices status={props.status} />
      <LeadFilters cohorts={props.cohorts} cohorte={filter.cohorte} search={filter.search} csvHref={csvHref} />
      <p>{messages.leadsCount(leads.length, props.total)}</p>
      {leads.length === 0 ? (
        <p>{messages.noLeads}</p>
      ) : (
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{messages.columnDate}</th>
                <th>{messages.columnName}</th>
                <th>{messages.columnPhone}</th>
                <th>{messages.columnEmail}</th>
                <th>{messages.columnLocality}</th>
                <th>{messages.columnCohort}</th>
                <th>{messages.columnForm}</th>
                <th>{messages.columnStatus}</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => (
                <LeadRow lead={lead} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Layout>
  );
}

function CohortForm(props: { error?: string; value?: Cohort }) {
  return (
    <form method="post" action={PATHS.cohorts} class="narrow">
      <div class="field">
        <label class="field-label" for="startsOn">
          {messages.cohortStartsOn}
        </label>
        <input id="startsOn" type="text" name="startsOn" required value={props.value?.startsOn} />
      </div>
      <div class="field">
        <label class="field-label" for="name">
          {messages.cohortName}
        </label>
        <input id="name" type="text" name="name" required maxlength={COHORT_NAME_MAX} value={props.value?.name} />
      </div>
      {props.error && (
        <p class="field-error" role="alert">
          {props.error}
        </p>
      )}
      <button type="submit" class="btn">
        {messages.addCohort}
      </button>
    </form>
  );
}

export function CohortsPage(props: PageProps & { cohorts: Cohort[]; error?: string; value?: Cohort }) {
  const { user, environment, cohorts } = props;
  const canEdit = can(user, "cohortes.editar");
  return (
    <Layout environment={environment} user={user} title={messages.cohortsHeading}>
      <Navigation />
      <h1 class="page-title">{messages.cohortsHeading}</h1>
      <p>{messages.cohortsIntro}</p>
      {cohorts.length === 0 ? (
        <p>{messages.noCohorts}</p>
      ) : (
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{messages.cohortStartsOn}</th>
                <th>{messages.cohortName}</th>
                {canEdit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {cohorts.map((cohort) => (
                <tr>
                  <td>{formatDay(cohort.startsOn)}</td>
                  <td>{cohort.name}</td>
                  {canEdit && (
                    <td>
                      <form method="post" action={PATHS.cohortsRemove}>
                        <input type="hidden" name="startsOn" value={cohort.startsOn} />
                        <button type="submit" class="btn btn-quiet btn-small">
                          {messages.removeCohort}
                        </button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && <CohortForm error={props.error} value={props.value} />}
    </Layout>
  );
}

const TRIGGER_LABEL: Record<SyncTrigger, string> = {
  automatica: messages.triggerAutomatic,
  manual: messages.triggerManual,
};

function RunsTable(props: { runs: SyncRun[] }) {
  return (
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{messages.runStarted}</th>
            <th>{messages.runTrigger}</th>
            <th>{messages.runResult}</th>
            <th>{messages.runNewLeads}</th>
            <th>{messages.runDetail}</th>
          </tr>
        </thead>
        <tbody>
          {props.runs.map((run) => (
            <tr>
              <td>{formatArgentinaMoment(run.startedAt)}</td>
              <td>{TRIGGER_LABEL[run.trigger]}</td>
              <td>
                {run.status === "ok" ? (
                  <span class="badge badge-positive">{messages.runOk}</span>
                ) : (
                  <span class="badge badge-danger">{messages.runError}</span>
                )}
              </td>
              <td>{run.newLeads}</td>
              <td>{run.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FormsTable(props: { forms: KnownForm[] }) {
  return (
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{messages.columnForm}</th>
            <th>{messages.formPage}</th>
            <th>{messages.formStatus}</th>
            <th>{messages.formFirstSeen}</th>
          </tr>
        </thead>
        <tbody>
          {props.forms.map((form) => (
            <tr>
              <td>{form.name}</td>
              <td>{form.pageName}</td>
              <td>{form.status}</td>
              <td>{formatArgentinaMoment(form.firstSeenAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SyncPage(props: PageProps & { runs: SyncRun[]; forms: KnownForm[]; status: SyncStatusNotice }) {
  const { user, environment, runs, forms } = props;
  return (
    <Layout environment={environment} user={user} title={messages.syncHeading}>
      <Navigation />
      <h1 class="page-title">{messages.syncHeading}</h1>
      <p>{messages.syncIntro}</p>
      <StatusNotices status={props.status} />
      {can(user, "sync.ejecutar") && (
        <form method="post" action={PATHS.sync}>
          <button type="submit" class="btn">
            {messages.syncNow}
          </button>
        </form>
      )}
      <h2>{messages.formsHeading}</h2>
      {forms.length === 0 ? <p>{messages.noForms}</p> : <FormsTable forms={forms} />}
      <h2>{messages.runsHeading}</h2>
      {runs.length === 0 ? <p>{messages.noRuns}</p> : <RunsTable runs={runs} />}
    </Layout>
  );
}

export function ErrorPage(props: { environment: Environment; status: number; message: string }) {
  return (
    <Layout environment={props.environment} title={messages.errorHeading}>
      <h1 class="page-title">{props.status}</h1>
      <p>{props.message}</p>
    </Layout>
  );
}
