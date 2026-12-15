const WORKER_URL = "https://truecert.sani2005bro2005.workers.dev/";

const $ = id => document.getElementById(id);
const form = $("verify-form");
const idField = $("cert-id");
const nameField = $("cert-name");
const teamInput = $("cert-team");
const teamSelect = $("cert-team-select");
const teamLabel = $("team-label");
const teamHint = $("team-hint");
const eventNote = $("event-note");
const result = $("result");
const button = form.querySelector("button");
const fixedEvent = document.body.dataset.event || "";
const defaultNote = eventNote.textContent;

const events = {};
const pending = {};

const okIcon = `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const failIcon = `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>`;

function esc(value) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, ch => map[ch]);
}

async function ask(path) {
  // WORKER_URL may end with "/", and the paths below start with one
  const res = await fetch(WORKER_URL.replace(/\/+$/, "") + path);
  return res.json();
}

// Same idea as normalizeTeam() in worker.js. Only used to match a link's team to a dropdown option.
function normTeam(s) {
  return s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/* ---------- field errors (shown under each field instead of the browser popup) ---------- */
form.noValidate = true;

function errorNote(field) {
  return $(field === teamInput || field === teamSelect ? "cert-team-error" : field.id + "-error");
}

function setError(field, message) {
  const note = errorNote(field);
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", note.id);
  note.textContent = message;
  note.hidden = false;
}

function clearError(field) {
  field.removeAttribute("aria-invalid");
  field.removeAttribute("aria-describedby");
  errorNote(field).hidden = true;
}

[idField, nameField, teamInput, teamSelect].forEach(field => {
  ["input", "change"].forEach(name => field.addEventListener(name, () => clearError(field)));
});

function teamControl() { return teamSelect.hidden ? teamInput : teamSelect; }
function teamValue() { return teamControl().value.trim(); }

function validate() {
  const team = teamControl();
  const teamMessage = team.disabled ? "Enter a valid certificate ID first."
    : team === teamSelect ? "Choose the team." : "Enter the team name.";
  const checks = [
    [idField, "Enter the certificate ID."],
    [nameField, "Enter the name on the certificate."],
    [team, teamMessage],
  ];
  let first = null;
  checks.forEach(([field, message]) => {
    if (field.value.trim() === "") {
      setError(field, message);
      first = first || field;
    } else {
      clearError(field);
    }
  });
  if (first && !first.disabled) first.focus();
  return !first;
}

/* ---------- ID parsing: EVENT-<marker letter><10 hex> ---------- */
function cleanId(raw) {
  const id = raw.replace(/\s+/g, "").toUpperCase();
  if (fixedEvent && id && !id.includes("-")) return fixedEvent + "-" + id;
  return id;
}

function codeFor(raw) {
  if (fixedEvent) return fixedEvent;
  const match = /^([A-Z0-9]{2,8})-/.exec(cleanId(raw));
  return match ? match[1] : "";
}

function markerFor(raw) {
  const match = /^[A-Z0-9]{2,8}-([A-Z])/.exec(cleanId(raw));
  return match ? match[1] : "";
}

/* ---------- team field: off, free text, or dropdown, depending on the certificate type ---------- */
function teamOff(placeholder) {
  teamSelect.hidden = true;
  teamInput.hidden = false;
  teamInput.disabled = true;
  teamInput.placeholder = placeholder;
  teamLabel.htmlFor = teamInput.id;
  teamLabel.textContent = "Team";
  teamHint.textContent = "";
}

function teamText() {
  teamSelect.hidden = true;
  teamInput.hidden = false;
  teamInput.disabled = false;
  teamInput.placeholder = "";
  teamLabel.htmlFor = teamInput.id;
  teamLabel.textContent = "Team name";
  teamHint.textContent = "Capital letters, spaces and symbols do not matter.";
}

function teamChoice(teams) {
  const keep = teamSelect.value;
  teamSelect.innerHTML = "";
  teamSelect.add(new Option("Choose a team", ""));
  teams.forEach(team => teamSelect.add(new Option(team, team)));
  if (teams.includes(keep)) teamSelect.value = keep;
  teamInput.hidden = true;
  teamSelect.hidden = false;
  teamSelect.disabled = false;
  teamLabel.htmlFor = teamSelect.id;
  teamLabel.textContent = "Team";
  teamHint.textContent = "";
}

function render() {
  const raw = idField.value;
  const code = codeFor(raw);
  const ev = code ? events[code] : null;

  if (!code || !ev) {
    eventNote.textContent = defaultNote;
    return teamOff("Enter the ID first");
  }
  if (!ev.found) {
    eventNote.textContent = "No event matches this code. Check the start of the ID.";
    return teamOff("Enter the ID first");
  }

  eventNote.textContent = ev.event + ", issued by " + ev.org;
  const marker = markerFor(raw);
  if (!marker) return teamOff("Enter the full ID first");

  const type = Object.hasOwn(ev.types, marker) ? ev.types[marker] : null;
  if (!type) {
    eventNote.textContent = "This ID is not valid for " + ev.event + ". Check the ID.";
    return teamOff("Enter the ID first");
  }
  if (type.team === "select") teamChoice(type.teams);
  else teamText();
}

function showLoadError() {
  eventNote.textContent = "Could not load the event details. Check your connection and try again.";
  teamOff("Enter the ID first");
}

function loadEvent(code) {
  if (code in events) return Promise.resolve(events[code]);
  if (!pending[code]) {
    pending[code] = ask("/event?code=" + encodeURIComponent(code))
      .then(data => {
        if (data.error) throw new Error("service");
        events[code] = data;
        return data;
      })
      .finally(() => { delete pending[code]; });
  }
  return pending[code];
}

async function showEvent(code) {
  if (!code) return render();
  try {
    await loadEvent(code);
  } catch {
    if (code === codeFor(idField.value)) showLoadError();
    return;
  }
  if (code === codeFor(idField.value)) render();
}

function setTeam(value) {
  if (teamSelect.hidden) {
    teamInput.value = value;
    return;
  }
  const match = [...teamSelect.options].find(option => option.value && normTeam(option.value) === normTeam(value));
  teamSelect.value = match ? match.value : "";
}

/* ---------- results ---------- */
function shareUrl(entered) {
  return location.origin + location.pathname + "?" + new URLSearchParams(entered);
}

function linkedinUrl(data, entered) {
  const params = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: data.event,
    certId: entered.id,
    certUrl: shareUrl(entered),
  });
  if (data.linkedin_org_id) params.set("organizationId", data.linkedin_org_id);
  else params.set("organizationName", data.org);

  let year, month;
  const iso = /^(\d{4})-(\d{2})/.exec(data.date_iso || "");
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
  } else {
    const issued = new Date(data.date);
    if (!isNaN(issued)) {
      year = issued.getFullYear();
      month = issued.getMonth() + 1;
    }
  }
  if (year) {
    params.set("issueYear", year);
    params.set("issueMonth", month);
  }
  return "https://www.linkedin.com/profile/add?" + params;
}

function showValid(data, entered) {
  const rows = [
    ["Issued to", entered.name],
    ["Certificate", data.type],
    ["Team", entered.team],
    ["Event", data.event],
    ["Issued by", data.org],
    ["Date", data.date],
    ["Certificate ID", entered.id],
  ];
  const logo = !fixedEvent && data.logo
    ? `<img class="org-logo" src="logos/${esc(data.logo)}" alt="">`
    : "";

  result.className = "ok";
  result.innerHTML = `
    ${logo}
    <p class="status">${okIcon}Certificate verified</p>
    <p class="note">The ID, name and team match what ${esc(data.org)} issued. Compare the details below with the certificate you are checking.</p>
    <dl class="record">
      ${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}
    </dl>
    <a class="share" href="${esc(linkedinUrl(data, entered))}" target="_blank" rel="noopener"><span class="in" aria-hidden="true">in</span>Add to LinkedIn profile</a>`;
}

function showInvalid() {
  result.className = "fail";
  result.innerHTML = `
    <p class="status">${failIcon}No matching certificate</p>
    <div class="note">
      <p>The details you entered do not match a certificate we can confirm. Please check that:</p>
      <ul>
        <li>the ID is copied exactly, including every letter and digit</li>
        <li>the name is spelled as printed (capital letters and extra spaces do not matter)</li>
        <li>the team is the one printed on the certificate (capital letters and symbols do not matter)</li>
      </ul>
      <p>If all three are correct and it still fails, contact the organisation that issued the certificate.</p>
    </div>`;
}

function showProblem() {
  result.className = "fail";
  result.innerHTML = `
    <p class="status">${failIcon}Verification is unavailable</p>
    <p class="note">The verification service could not be reached. Try again in a moment.</p>`;
}

async function check(entered) {
  button.disabled = true;
  button.textContent = "Checking...";
  try {
    const data = await ask("/?" + new URLSearchParams(entered));
    if (data.error) showProblem();
    else if (data.valid) showValid(data, entered);
    else showInvalid();
  } catch {
    showProblem();
  }
  button.disabled = false;
  button.textContent = "Verify certificate";
  result.scrollIntoView({ block: "nearest" });
}

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!validate()) return;
  check({ id: cleanId(idField.value), name: nameField.value.trim(), team: teamValue() });
});

idField.addEventListener("input", () => showEvent(codeFor(idField.value)));

/* ---------- start-up: fixed event page, or a link carrying ?id=&name=&team= ---------- */
render();
if (fixedEvent) showEvent(fixedEvent);

const params = new URLSearchParams(location.search);
if (params.get("id")) {
  idField.value = cleanId(params.get("id"));
  nameField.value = params.get("name") || "";
  const wantedTeam = params.get("team") || "";
  const code = codeFor(idField.value);
  loadEvent(code)
    .then(() => {
      render();
      setTeam(wantedTeam);
      if (nameField.value && teamValue()) {
        check({ id: idField.value, name: nameField.value.trim(), team: teamValue() });
      }
    })
    .catch(showLoadError);
}
