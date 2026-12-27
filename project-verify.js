'use strict';
const path = require('path');
const CLI = require('./lib/cli');
const { validateBlankProject } = require('./lib/eprj3');

function requireOk(result, stage) {
  if (!result?.ok) throw Object.assign(new Error(`${stage}: ${JSON.stringify(result?.error || result)}`), { code: 'VERIFY_FAILED' });
  return result.value;
}

function verifyProject(projectPath, options = {}) {
  const project = CLI.projectIndex(projectPath);
  const initial = validateBlankProject(project);
  const bin = CLI.findCli(options.cli);
  const timeout = Number(options.timeout || 60000);
  if (!Number.isFinite(timeout) || timeout < 1000) throw new Error('invalid timeout');
  // Do not open a project already held by a user's or another script's session.
  const sessions = requireOk(CLI.run(bin, ['session', 'list']), 'list sessions');
  if (sessions.some(s => s.path && path.resolve(s.path).toLowerCase() === path.resolve(project).toLowerCase() && s.status !== 'closed')) {
    throw Object.assign(new Error('close the existing project session before round-trip verification'), { code: 'PROJECT_IN_USE' });
  }
  const format = [];
  for (const file of Object.values(initial.files)) {
    const value = requireOk(CLI.run(bin, ['format', 'validate', '--file', file], { timeout }), 'format validate');
    if (!value.ok || value.summary.error) throw Object.assign(new Error(`format validation failed: ${JSON.stringify(value.problems)}`), { code: 'FORMAT_INVALID' });
    format.push({ file, summary: value.summary, problems: value.problems });
  }
  const passes = [];
  for (let pass = 0; pass < 2; pass++) {
    const opened = requireOk(CLI.run(bin, ['open', '--path', project, '--headless', 'true', '--mode', 'offline'], { timeout }), 'open');
    if (!opened.sessionId) throw new Error('open returned no session');
    let failure;
    try {
      if (opened.mode !== 'OFFLINE') throw new Error('session is not OFFLINE');
      const deadline = Date.now() + timeout;
      let ready = false;
      while (Date.now() < deadline) {
        ready = CLI.invoke(bin, opened.sessionId,
          'return await eda.dmt_Project.waitForReady(undefined, 2000);', { timeout: 5000 });
        if (ready) break;
        CLI.sleep(300);
      }
      if (!ready) throw new Error('project initialization timed out');
      const expected = JSON.stringify(initial.ids);
      const result = CLI.invoke(bin, opened.sessionId, `
        if (!(await eda.sys_Environment.isOfflineMode())) throw new Error('not offline');
        if (!(await eda.dmt_Project.waitForReady())) throw new Error('project not ready');
        const expected = ${expected};
        const boards = await eda.dmt_Board.getAllBoardsInfo();
        const sch = await eda.dmt_Schematic.getAllSchematicsInfo();
        const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
        if (boards.length !== 1 || sch.length !== 1 || pcbs.length !== 1 || sch[0].page?.length !== 1)
          throw new Error('unexpected document counts');
        if (boards[0].uuid !== expected.board || boards[0].schematic?.uuid !== expected.schematic ||
            boards[0].pcb?.uuid !== expected.pcb || sch[0].page[0].uuid !== expected.page)
          throw new Error('document identities/associations changed');
        const documents = [];
        for (const [uuid,kind] of [[expected.page,'sch'],[expected.pcb,'pcb']]) {
          const tab = await eda.dmt_EditorControl.openDocument(uuid);
          if (!tab || !(await eda.dmt_EditorControl.waitForDocumentReady(tab))) throw new Error(kind+' not ready');
          if (!(await eda[kind+'_Document'].save())) throw new Error(kind+' save failed');
          documents.push({kind,uuid,opened:true,saved:true});
        }
        const info = await eda.dmt_Project.getCurrentProjectInfo();
        const persisted = await eda.sch_SourceDocument.waitForPersistReady({projectId:info.uuid,timeoutMs:60000});
        if (!persisted.ok || persisted.value?.notApplicable) throw new Error('folder persistence failed');
        return {offline:true,version:await eda.sys_Environment.getEditorCurrentVersion(),documents,persisted};
      `, { timeout });
      passes.push(result);
    } catch (e) { failure = e; }
    // Close exactly the session created by this pass, including on failures.
    try { requireOk(CLI.run(bin, ['session', 'close', '--session', opened.sessionId, '--destroy', 'true']), 'close'); }
    catch (e) { if (!failure) failure = e; else failure.message += `; ${e.message}`; }
    if (failure) throw failure;
    const after = validateBlankProject(project);
    if (JSON.stringify(after.ids) !== JSON.stringify(initial.ids)) throw new Error('disk identities changed');
  }
  return { passed: true, mode: 'OFFLINE', format, passes };
}

if (require.main === module) {
  try {
    const args = CLI.parseArgs(process.argv.slice(2));
    if (!args.project) throw new Error('usage: node project-verify.js --project <blank eprj3> [--cli <exe>]');
    CLI.print('verify_project', verifyProject(args.project, args));
  } catch (e) { CLI.fail('verify_project', e); }
}
module.exports = { verifyProject };
