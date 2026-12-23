// What agents ask of SQL Server's console (`sqlserver ask`) is left in the main window's folder, and a
// mod may write only in its own window's. So a window with the console open copies the requests to
// its own folder, and windows.ps1 takes back what became of them.
export const REQUEST = /^[a-z0-9]{6,40}$/;
const ids = (files, end) => new Set(files.filter((f) => f.endsWith(end)).map((f) => f.slice(0, -end.length)).filter((id) => REQUEST.test(id)));

// `known`: the requests this window already copied. Files are plain names.
export function relayPlan({ mainInbox, inbox, outbox, known }) {
  const asked = ids(mainInbox, ".json"), told = ids(mainInbox, ".seen"), here = ids(inbox, ".json"), seen = ids(inbox, ".seen");
  return {
    copy: [...asked].filter((id) => !here.has(id) && !known.has(id)),
    seen: [...seen].filter((id) => asked.has(id) && !told.has(id)),
    taken: [...asked].filter((id) => !here.has(id) && known.has(id)), // opened or refused here
    drop: [...here].filter((id) => !asked.has(id)), // answered elsewhere, or the agent gave up
    unsee: [...seen].filter((id) => !asked.has(id)),
    answers: [...ids(outbox, ".json")],
  };
}
