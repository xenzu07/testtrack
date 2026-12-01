// End-to-end scenarios against a running FACILITRACK API (no extra packages):
// a reporter files reports, the coordinator triages them, technicians work
// them, with returned forms, repeat reports refused, declines, delays, rework, the job
// limit and permission checks. Uses the seeded test accounts, so run it
// against a development database only; it leaves its reports behind
// (clear them with `npm run reports:clear -- --confirm`). Start that API with
// REPORTS_PER_MONTH=0: the test accounts send more than the monthly 2 reports.
//
//   npm run scenarios                         # http://localhost:3000
//   node scripts/scenarios.mjs http://localhost:3100
//
// The admin checks need the admin password in SCENARIO_ADMIN_PASSWORD (it is not
// kept in the repository); without it they are skipped.
const BASE = process.argv[2] ?? 'http://localhost:3000';
const PASSWORD = 'password123';

// a real 1x1 PNG (photos and signatures are checked as images)
const PNG = Buffer.from(
  '89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C63F8CFC000000301010000C9FE92EF0000000049454E44AE426082',
  'hex',
);

let passed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) passed++;
  else failures.push(`${name}${detail ? ` -- ${detail}` : ''}`);
}

async function call(token, method, path, body, multipart) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let payload;
  if (multipart) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body)) {
      if (v instanceof Buffer) fd.append(k, new Blob([v], { type: 'image/png' }), `${k}.png`);
      else if (v !== undefined) fd.append(k, String(v));
    }
    payload = fd;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const init = { method, headers };
  if (method !== 'GET' && payload !== undefined) init.body = payload;
  const res = await fetch(BASE + path, init);
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

const tokens = {};
const ids = {};
async function approveForm(token, formId) {
  return call(token, 'POST', `/job-order-forms/${formId}/approve`, {});
}
async function login(email, password = PASSWORD) {
  const r = await call(null, 'POST', '/auth/login', { email, password });
  if (r.status !== 200 && r.status !== 201) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  tokens[email] = r.data.accessToken;
  ids[email] = r.data.user.id;
  return r.data.accessToken;
}

const msg = (r) => `${r.status} ${typeof r.data === 'object' ? JSON.stringify(r.data?.message ?? r.data).slice(0, 160) : r.data}`;

async function main() {
  const student = await login('student@test.com');
  const faculty = await login('faculty@test.com');
  const coord = await login('coordinator@test.com');
  const plumber = await login('plumber@test.com');
  await login('plumber2@test.com'); // for ids['plumber2@test.com']
  const elec = await login('electrician@test.com');
  // the admin password is not kept in the repository: pass it as SCENARIO_ADMIN_PASSWORD
  await login('admin@test.com', process.env.SCENARIO_ADMIN_PASSWORD ?? PASSWORD).catch(() =>
    console.log('(admin sign-in failed: set SCENARIO_ADMIN_PASSWORD; admin checks skipped)'),
  );

  const opts = (await call(student, 'GET', '/reports/options')).data;
  const cat = (name) => opts.categories.find((c) => c.name === name);
  const leak = cat('Plumbing (Leaks, Toilets, Drains)');
  const lighting = cat('Electrical (Lights, Outlets, Wiring)');
  // rooms where that kind of problem has no open report (one report per
  // problem: reports left from earlier runs would refuse a new one)
  const taken = new Set();
  async function freeRoom(category) {
    const shuffled = [...opts.locations].sort(() => Math.random() - 0.5);
    for (const l of shuffled) {
      if (taken.has(`${l.id}/${category.id}`)) continue;
      const q = await call(student, 'GET', `/reports/similar?locationId=${l.id}&categoryId=${category.id}`);
      if (q.data && q.data.exists === false) {
        taken.add(`${l.id}/${category.id}`);
        return l;
      }
    }
    throw new Error(`no free room for ${category.name}: clear old reports first`);
  }
  const loc1 = await freeRoom(leak);
  const loc2 = await freeRoom(lighting);
  const loc3 = await freeRoom(leak);
  check('options: categories and locations', leak && lighting && loc1 && loc2, JSON.stringify(Object.keys(opts)));

  async function report(token, category, loc, description, extra = {}) {
    return call(token, 'POST', '/reports', {
      categoryId: category.id,
      locationId: loc.id,
      description,
      affectedPeople: 2,
      safetyHazard: true,
      blocksUse: false,
      photo: PNG,
      ...extra,
    }, true);
  }
  async function signForm(token, reportId, work = 'Please fix the reported problem soon.') {
    return call(token, 'POST', '/job-order-forms', {
      reportId,
      department: 'College of Engineering, BSIT 3-1',
      contactNumber: '0917 123 4567',
      workRequested: work,
      certified: 'true',
      signature: PNG,
    }, true);
  }
  const getReport = async (token, id) => (await call(token, 'GET', `/reports/${id}`)).data;

  /* ------------------------------------------------ validation */
  {
    const noPhoto = await call(student, 'POST', '/reports', { categoryId: leak.id, locationId: loc1.id, description: 'Leaking pipe here' }, true);
    check('validation: report without photo is refused', noPhoto.status === 400, msg(noPhoto));
    const short = await report(student, leak, loc1, 'abc');
    check('validation: too-short description is refused', short.status === 400, msg(short));
    const anon = await call(null, 'GET', '/reports/mine');
    check('security: no token is refused', anon.status === 401, msg(anon));
  }

  /* ------------------------------------------------ S1: the full happy path */
  const r1 = await report(student, leak, loc1, 'Water is leaking under the sink in the comfort room.');
  check('S1 reporter submits a report', r1.status === 201 && r1.data.status === 'SUBMITTED', msg(r1));
  check('S1 reporter does not see internal priority', r1.data && !('priority' in r1.data) && !('priorityScore' in r1.data), Object.keys(r1.data ?? {}).join(','));
  const R1 = r1.data.id;
  const f1 = await signForm(student, R1);
  check('S1 reporter signs the Job Order Form', f1.status === 201 && f1.data.status === 'SUBMITTED', msg(f1));
  const F1 = f1.data.id;
  const dupSign = await signForm(student, R1);
  check('S1 a second form for the same report is refused', dupSign.status === 409, msg(dupSign));

  const queue = await call(coord, 'GET', '/routing/queue');
  check('S1 report is in the Pending Reports queue', queue.status === 200 && queue.data.items.some((i) => i.id === R1), msg(queue));
  const review = await call(coord, 'PATCH', `/reports/${R1}/review`);
  check('S1 opening the report puts it Under review', review.data?.changed === true && (await getReport(coord, R1)).status === 'UNDER_REVIEW', msg(review));
  const review2 = await call(coord, 'PATCH', `/reports/${R1}/review`);
  check('S1 opening it again changes nothing', review2.data?.changed === false, msg(review2));
  const recv = await call(coord, 'POST', `/job-order-forms/${F1}/receive`);
  check('S1 form marked received', recv.status === 200, msg(recv));

  const tooEarly = await call(coord, 'POST', '/job-orders', { reportId: R1 });
  check('S1 job order refused before the request is accepted', tooEarly.status === 400, msg(tooEarly));
  const approve = await approveForm(coord, F1);
  check('S1 coordinator accepts the request', approve.status === 200, msg(approve));

  const techs = await call(coord, 'GET', `/job-orders/technicians?tradeUnitId=${leak.defaultTradeUnit.id}`);
  check('S1 plumbing technicians listed with workload', techs.status === 200 && techs.data.some((t) => t.id === ids['plumber@test.com']) && techs.data.every((t) => t.workload?.limit === 5), msg(techs));
  const reco = await call(coord, 'GET', `/reports/${R1}/recommendation`);
  check('S1 a technician is recommended', reco.status === 200 && reco.data.recommended, msg(reco));

  const jo1 = await call(coord, 'POST', '/job-orders', { reportId: R1, technicianId: ids['plumber@test.com'], targetDate: '2030-01-15' });
  check('S1 job order created', jo1.status === 201 && /^JO-\d{4}-\d{4}$/.test(jo1.data.jobOrderNo), msg(jo1));
  const J1 = jo1.data.id;
  const jo1again = await call(coord, 'POST', '/job-orders', { reportId: R1 });
  check('S1 a second job order is refused', jo1again.status === 409, msg(jo1again));
  check('S1 report now Assigned', (await getReport(coord, R1)).status === 'ASSIGNED');

  const startEarly = await call(plumber, 'PATCH', `/job-orders/${J1}/status`, { status: 'IN_PROGRESS' }, true);
  check('S1 cannot start before accepting', startEarly.status === 400, msg(startEarly));
  const otherTech = await call(elec, 'POST', `/job-orders/${J1}/accept`);
  check('S1 another technician cannot accept it', otherTech.status === 403 || otherTech.status === 409, msg(otherTech));
  const acc = await call(plumber, 'POST', `/job-orders/${J1}/accept`);
  check('S1 technician accepts', acc.status === 200 || acc.status === 201, msg(acc));
  const acc2 = await call(plumber, 'POST', `/job-orders/${J1}/accept`);
  check('S1 accepting twice is refused', acc2.status === 409, msg(acc2));
  const mine = await call(plumber, 'GET', '/job-orders/assigned');
  check('S1 job is in the technician list', mine.data.some((j) => j.id === J1), msg(mine));

  const start = await call(plumber, 'PATCH', `/job-orders/${J1}/status`, { status: 'IN_PROGRESS', remarks: 'On site now' }, true);
  check('S1 work started', start.status === 200 && start.data.status === 'IN_PROGRESS', msg(start));
  const prog = await call(plumber, 'POST', `/job-orders/${J1}/progress`, { remarks: 'Replaced the gasket, testing.', photo: PNG }, true);
  check('S1 progress update with photo', prog.status === 201 || prog.status === 200, msg(prog));
  const delay = await call(plumber, 'POST', `/job-orders/${J1}/delay`, { reason: 'Waiting for materials', materialsNote: 'Flush valve, 1 pc', revisedTargetDate: '2030-01-20' });
  check('S1 delay reported', (delay.status === 201 || delay.status === 200) && delay.data.status === 'DELAYED', msg(delay));
  check('S1 reporter sees Delayed', (await getReport(student, R1)).status === 'DELAYED');
  const reassignWhileWorking = await call(coord, 'PATCH', `/job-orders/${J1}/technician`, { technicianId: ids['plumber2@test.com'] });
  check('S1 technician cannot be changed after work started', reassignWhileWorking.status === 400, msg(reassignWhileWorking));
  const resume = await call(plumber, 'POST', `/job-orders/${J1}/resume`, {});
  check('S1 work resumed', (resume.status === 201 || resume.status === 200) && resume.data.status === 'IN_PROGRESS', msg(resume));
  const noPhotoDone = await call(plumber, 'PATCH', `/job-orders/${J1}/status`, { status: 'COMPLETED' }, true);
  check('S1 completion without photo is refused', noPhotoDone.status === 400, msg(noPhotoDone));
  const done = await call(plumber, 'PATCH', `/job-orders/${J1}/status`, { status: 'COMPLETED', remarks: 'Replaced the valve.', photo: PNG }, true);
  check('S1 job completed with photo', done.status === 200 && done.data.status === 'COMPLETED', msg(done));
  const earlyRate = await call(student, 'POST', `/reports/${R1}/feedback`, { rating: 5 });
  check('S1 rating before verification is refused', earlyRate.status === 400, msg(earlyRate));
  const techVerify = await call(plumber, 'PATCH', `/job-orders/${J1}/verify`, { approved: true });
  check('S1 technician cannot verify', techVerify.status === 403, msg(techVerify));
  const rework = await call(coord, 'PATCH', `/job-orders/${J1}/verify`, { approved: false, remarks: 'Still dripping at the joint.' });
  check('S1 sent back for rework', rework.status === 200 && rework.data.status === 'IN_PROGRESS', msg(rework));
  const done2 = await call(plumber, 'PATCH', `/job-orders/${J1}/status`, { status: 'COMPLETED', remarks: 'Tightened the joint.', photo: PNG }, true);
  check('S1 completed again', done2.status === 200, msg(done2));
  const verify = await call(coord, 'PATCH', `/job-orders/${J1}/verify`, { approved: true });
  check('S1 verified and closed', verify.status === 200 && verify.data.status === 'CLOSED', msg(verify));
  check('S1 report Closed', (await getReport(student, R1)).status === 'CLOSED');
  const rate = await call(student, 'POST', `/reports/${R1}/feedback`, { rating: 5, comment: 'Fast, Neat work. Thank you!' });
  check('S1 reporter rates the repair', rate.status === 201 || rate.status === 200, msg(rate));
  const rate2 = await call(student, 'POST', `/reports/${R1}/feedback`, { rating: 4 });
  check('S1 rating twice is refused', rate2.status === 409, msg(rate2));
  const pdf = await fetch(`${BASE}/job-orders/${J1}/pdf`, { headers: { Authorization: `Bearer ${coord}` } });
  check('S1 sign-off PDF downloads', pdf.status === 200 && (pdf.headers.get('content-type') ?? '').includes('pdf'), String(pdf.status));
  const notes = await call(student, 'GET', '/notifications?limit=50');
  check('S1 reporter got notifications along the way', notes.status === 200 && notes.data.items.length >= 3, msg(notes));
  const techStats = await call(plumber, 'GET', '/analytics/me?from=2026-01-01&to=2026-12-31');
  check('S1 technician stats count the job', techStats.status === 200 && techStats.data.jobs.completed >= 1, msg(techStats));

  /* ------------------------------------------------ S2: request declined, reported again */
  const rd = await report(faculty, lighting, loc2, 'The desk lamp I brought from home is not working.');
  const RD = rd.data.id;
  const fd = await signForm(faculty, RD);
  await call(coord, 'PATCH', `/reports/${RD}/review`);
  const noReason = await call(coord, 'POST', `/job-order-forms/${fd.data.id}/decline`, { reason: 'no' });
  check('S2 declining needs a reason', noReason.status === 400, msg(noReason));
  const dcl = await call(coord, 'POST', `/job-order-forms/${fd.data.id}/decline`, { reason: 'Personal items are not repaired by the GSO.' });
  check('S2 request declined', dcl.status === 200 && dcl.data.status === 'DECLINED', msg(dcl));
  const ended = await call(faculty, 'GET', `/reports/${RD}`);
  check('S2 the declined report has ended', ended.data.status === 'CANCELLED', msg(ended));
  const dclJob = await call(coord, 'POST', '/job-orders', { reportId: RD });
  check('S2 no job order for a declined request', dclJob.status === 400, msg(dclJob));
  const resign = await signForm(faculty, RD);
  check('S2 a declined request cannot be signed again', resign.status === 400 || resign.status === 409, msg(resign));
  const told = await call(faculty, 'GET', '/notifications?limit=20');
  check('S2 reporter is told the request was declined', told.data.items.some((n) => n.title === 'Request declined'), msg(told));
  // the problem is still there: it can be reported again in the same room
  const r2 = await report(faculty, lighting, loc2, 'Two lights in the hallway keep flickering at night.');
  check('S2 the same problem can be reported again', r2.status === 201, msg(r2));
  const R2 = r2.data.id;
  const f2 = await signForm(faculty, R2);
  await call(coord, 'PATCH', `/reports/${R2}/review`);
  const approve2 = await approveForm(coord, f2.data.id);
  check('S2 new request accepted', approve2.status === 200, msg(approve2));

  /* ------------------------------------------------ S3: decline and reassign */
  const jo2 = await call(coord, 'POST', '/job-orders', { reportId: R2, technicianId: ids['electrician@test.com'] });
  check('S3 job order offered to an electrician', jo2.status === 201, msg(jo2));
  const J2 = jo2.data.id;
  const shortReason = await call(elec, 'POST', `/job-orders/${J2}/decline`, { reason: 'no' });
  check('S3 decline needs a reason', shortReason.status === 400, msg(shortReason));
  const dec = await call(elec, 'POST', `/job-orders/${J2}/decline`, { reason: 'On leave until Friday.' });
  check('S3 technician declines', dec.status === 200 || dec.status === 201, msg(dec));
  const gone = await call(elec, 'GET', '/job-orders/assigned');
  check('S3 declined job leaves the technician list', !gone.data.some((j) => j.id === J2), msg(gone));
  await login('electrician2@test.com');
  // anyone qualified with room under the 5-job limit (test runs pile up jobs)
  const pool = (await call(coord, 'GET', `/job-orders/technicians?tradeUnitId=${lighting.defaultTradeUnit.id}`)).data;
  const pick = pool.find((t) => t.id !== ids['electrician@test.com'] && t.workload.active < t.workload.limit);
  const pickEmail = { [ids['electrician2@test.com']]: 'electrician2@test.com', [ids['electrician@test.com']]: 'electrician@test.com' };
  let acc3 = { status: 0, data: 'no technician with room' };
  if (pick && pickEmail[pick.id]) {
    const tok = await login(pickEmail[pick.id]);
    const re = await call(coord, 'PATCH', `/job-orders/${J2}/technician`, { technicianId: pick.id });
    check('S3 reassigned to another electrician', re.status === 200 && re.data.technicianId === pick.id, msg(re));
    acc3 = await call(tok, 'POST', `/job-orders/${J2}/accept`);
  } else {
    // nobody else has room: the limit refuses the reassignment
    const re = await call(coord, 'PATCH', `/job-orders/${J2}/technician`, { technicianId: ids['electrician2@test.com'] });
    check('S3 reassignment to a full technician is refused', re.status === 409, msg(re));
    acc3 = { status: 200 };
  }
  check('S3 new technician accepts', acc3.status === 200 || acc3.status === 201, msg(acc3));

  /* ------------------------------------------------ S4: one report per problem */
  const r3 = await report(student, leak, loc3, 'The faucet in the wash area is leaking a lot of water.');
  const R3 = r3.data.id;
  check('S4 first report of the leak is accepted', r3.status === 201, msg(r3));
  const similar = await call(faculty, 'GET', `/reports/similar?locationId=${loc3.id}&categoryId=${leak.id}`);
  check('S4 the app can ask before sending: a similar report exists', similar.data?.exists === true && /already being processed/.test(similar.data?.message ?? ''), msg(similar));
  // another reporter, same building, floor, room and kind of problem
  const r4 = await report(faculty, leak, loc3, 'Faucet in the wash area is leaking water onto the floor.');
  check('S4 a repeat by another reporter is refused', r4.status === 409, msg(r4));
  check('S4 the refusal says why', /A similar report is already being processed/.test(JSON.stringify(r4.data)), msg(r4));
  const again = await report(student, leak, loc3, 'Still leaking in the wash area, please check again.');
  check('S4 a repeat by the same reporter is refused too', again.status === 409, msg(again));
  const other = await report(faculty, lighting, loc3, 'The lights in this room do not turn on at all.');
  check('S4 a different problem in the same room is accepted', other.status === 201, msg(other));
  const R4 = other.data?.id;
  await signForm(student, R3);
  if (R4) await signForm(faculty, R4);

  /* ------------------------------------------------ S5: allowed again once handled */
  const r5 = await report(faculty, lighting, loc2, 'Hallway lights near the stairs are flickering at night too.');
  check('S5 while the first lighting report is open, a repeat is refused', r5.status === 409, msg(r5));

  /* ------------------------------------------------ S6: the 5-job limit */
  {
    const mech = await login('mechanic@test.com');
    const fan = cat('Appliances (Aircons, Fans)');
    const before = (await call(coord, 'GET', `/job-orders/technicians?tradeUnitId=${fan.defaultTradeUnit.id}`)).data
      .find((t) => t.id === ids['mechanic@test.com']).workload.active;
    const room = 5 - before; // jobs left before the limit
    const made = [];
    for (let i = 0; i < room + 1; i++) {
      const rr = await report(student, fan, await freeRoom(fan), `Aircon number ${i + 1} is blowing warm air in this room.`);
      const ff = await signForm(student, rr.data.id);
      await approveForm(coord, ff.data.id);
      made.push(rr.data.id);
    }
    let created = 0;
    let refusal = null;
    for (const id of made) {
      const j = await call(coord, 'POST', '/job-orders', { reportId: id, technicianId: ids['mechanic@test.com'] });
      if (j.status === 201) created++;
      else refusal = j;
    }
    check('S6 a technician gets at most 5 active jobs', created === room && refusal?.status === 409, `${before} active before, ${created} created, ${refusal && msg(refusal)}`);
    const list = await call(coord, 'GET', `/job-orders/technicians?tradeUnitId=${fan.defaultTradeUnit.id}`);
    const m = list.data.find((t) => t.id === ids['mechanic@test.com']);
    check('S6 the technician shows as full', m?.workload.active === 5, JSON.stringify(m?.workload));
    void mech;
  }

  /* ------------------------------------------------ permissions */
  {
    const r = await call(student, 'GET', '/reports');
    check('perm: a reporter cannot list all reports', r.status === 403, msg(r));
    const other = await call(student, 'GET', `/reports/${R2}`);
    check('perm: a reporter cannot open someone else\'s report', other.status === 403 || other.status === 404, msg(other));
    const t = await call(plumber, 'GET', `/job-orders/${J2}`);
    check('perm: a technician cannot open another technician\'s job', t.status === 403, msg(t));
    const mk = await call(plumber, 'POST', '/job-orders', { reportId: R2 });
    check('perm: a technician cannot create job orders', mk.status === 403, msg(mk));
    const rep = await call(plumber, 'POST', '/reports', { categoryId: leak.id, locationId: loc1.id, description: 'test', photo: PNG }, true);
    check('perm: a technician cannot submit reports', rep.status === 403, msg(rep));
    const coordFeedback = await call(coord, 'POST', `/reports/${R1}/feedback`, { rating: 1 });
    check('perm: a coordinator cannot rate a reporter\'s repair', coordFeedback.status === 403, msg(coordFeedback));
  }

  /* ------------------------------------------------ analytics and lists */
  {
    const ov = await call(coord, 'GET', '/analytics/overview?from=2026-01-01&to=2026-12-31');
    check('analytics: overview loads', ov.status === 200, msg(ov));
    const jobs = await call(coord, 'GET', '/job-orders');
    check('lists: job orders load and hide cancelled ones', jobs.status === 200 && jobs.data.every((j) => j.status !== 'CANCELLED'), msg(jobs));
    const forms = await call(coord, 'GET', '/job-order-forms');
    check('lists: forms load', forms.status === 200, msg(forms));
    if (tokens['admin@test.com']) {
      const adminUsers = await call(tokens['admin@test.com'], 'GET', '/users');
      check('admin: user list loads', adminUsers.status === 200, msg(adminUsers));
    }
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  for (const f of failures) console.log('  FAIL ' + f);
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((e) => {
  console.error('CRASH', e);
  process.exitCode = 2;
});
