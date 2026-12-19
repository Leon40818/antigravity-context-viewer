'use strict';
// Synthetic example. Run from a PR 3 checkout in a clean test profile.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const storage = require(path.resolve('lib/meter-storage.js'));
const ledger = require(path.resolve('lib/meter-quota-ledger.js'));
const accountScopeKey = 'acct_0123456789abcdef';
const pool = 'shared_gemini_main';
const source = 'host_quota_summary';
const stateDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'quota-figure-'));
const options = { stateDir, tzOffsetMinutes:0, ledgerJsonPath: path.join(stateDir,'pricing_ledger_v1.json'),
  customModelsFile: path.join(stateDir, 'empty-models.json') };
const calls = [], snapshots = [];
const models = ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon'];
const mix = [6,3,1], rates = [.7125,1.3875,2.775];
let left = 1000;
const at = (daysAgo,hour) => Date.UTC(2026,11,19-daysAgo,hour);
for(let i=27;i>=0;i--) {
  const resetAtMs = at(7*(Math.ceil(i/7)-1),0);
  if(i%7===0) left=1000;
  if([4,12,23].includes(i))continue;
  function record(hour) {
    snapshots.push({source, accountScopeKey, isFresh:true, fetchedAtMs:at(i,hour), pools:{[pool]:{
      source,buckets:{weekly:{remainingFraction:left/1000,resetAtMs,source,precisionDecimals:1}}
    }}});
  }
  record(0);
  for(let j=0;j<4;j++) {
    const unmatched = i===2 && j===1;
    const onlyTotal = i===6 && j===2;
    const tenth = unmatched?25:onlyTotal?40:1+Math.round(Math.abs(Math.sin((i+3+j)*.91*(j+1)))*[15,29,18,49][j]);
    left-=tenth;
    assert.ok(left>=0);
    if(!unmatched) for(let k=0;k<3;k++) {
      const total = tenth*3000*mix[k];
      const usage = onlyTotal?{totalTokens:total}:{inputTokens:total*4/10,cacheTokens:total*5/10,outputTokens:total/10};
      calls.push({key:'synthetic-'+i+'-'+j+'-'+k, value:{accountScopeKey,timestamp:at(i,6*j+1+k),model:models[k],
        billingSource:'account_quota',...(k===1?{agentRole:'subagent'}:{}), ...usage}});
    }
    // A missing boundary forces estimated attribution for the following slot.
    record(6*j+5);
  }
}
assert.ok(storage.upsertSqliteLedgerCallsSync(options.ledgerJsonPath,{upserts:calls}).ok);
for(const snap of snapshots) assert.ok(ledger.ingestHostQuotaSnapshotToLedger(snap,options).ok);
const out=ledger.queryQuotaPeriodSummary({...options,accountScopeKey,startDayYmd:'2026-11-22',endDayYmd:'2026-12-19',profileOverview:true});
assert.ok(out.ok);
const {weeklyCapacity: cap,dailyMap}=out.byPool[pool];
console.log('Synthetic only',calls.length,'calls',snapshots.length,'snapshots',Object.keys(dailyMap).length,'days');
console.log(cap, 'coverage',Math.round(cap.pricedPp*1000/(cap.matchedPp+cap.unmatchedPp))/10);
assert.equal(cap.approxTotalTokens,30000000);
const avg=0.6*rates[0]+0.3*rates[1]+0.1*rates[2];
assert.deepEqual(cap.models.map(m=>m.equivalentTokens),rates.map(r=>Math.round(30000000*avg/r)));
assert.equal(cap.unmatchedPp,2.5);
assert.equal(Math.round((cap.matchedPp-cap.pricedPp)*10)/10,4);
assert.ok(dailyMap['2026-12-19'].estimated && dailyMap['2026-12-19'].resetCrossed);
