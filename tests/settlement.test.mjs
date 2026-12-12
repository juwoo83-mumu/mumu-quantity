import test from 'node:test';
import assert from 'node:assert/strict';
import {coverPrice,settlementCharge,settlementCopyText,revenueFromLedger,settlementReady,countValue,amount} from '../src/settlementMath.js';

test('cover unit billing follows existing owner work-entry rules',()=>{
 for(const [qty,price] of [[0,0],[1,12000],[2,15000],[3,18000],[4,22000],[5,25000],[6,29000]])
  assert.equal(coverPrice(qty),price,'cover '+qty);
});
test('towel-only adds 4,000 once per service',()=>{
 assert.equal(settlementCharge({duvet:0,small:1,large:2}),4000+700+1800);
 assert.equal(settlementCharge({duvet:2,small:1,large:2}),15000+700+1800);
 assert.equal(settlementCharge({duvet:0,small:0,large:0}),0);
});
test('copy keeps familiar quantity + balance format',()=>{
 assert.equal(settlementCopyText({duvet:2,small:5,large:3},32500),
  '이불 1세트, 수건 소 5, 대 3, 잔액 32,500원');
 assert.equal(settlementCopyText({duvet:1,small:0,large:2},-500),
  '이불 0.5세트, 수건 대 2, 잔액 -500원\n입금 확인 부탁드려요');
});
test('charging is revenue; deposits and excluded SK/personal are not',()=>{
 const rows=[
  {entry_type:'charge',signed_amount:-15000,revenue_category:'airbnb'},
  {entry_type:'topup',signed_amount:300000,revenue_category:'airbnb'},
  {entry_type:'charge',signed_amount:-110000,revenue_category:'sk'},
  {entry_type:'charge',signed_amount:-35000,revenue_category:'personal'},
  {entry_type:'correction',signed_amount:10000,revenue_category:'airbnb'},
  {entry_type:'refund',signed_amount:5000,revenue_category:'airbnb'}
 ];
 assert.equal(revenueFromLedger(rows),10000);
});
test('invalid quantities cannot generate a charge',()=>{
 assert.throws(()=>settlementCharge({duvet:-1,small:0,large:0}));
 assert.throws(()=>settlementCharge({duvet:1.5,small:0,large:0}));
});

test('same-day charges open at 13:00 KST, independently of delivery completion',()=>{
 const at1259=new Date('2026-12-12T03:59:59Z');
 const at1300=new Date('2026-12-12T04:00:00Z');
 assert.equal(settlementReady('2026-12-12',at1259),false);
 assert.equal(settlementReady('2026-12-12',at1300),true);
 assert.equal(settlementReady('2026-12-11',at1259),true);
 assert.equal(settlementReady('2026-12-13',at1300),false);
});

test('settlement first render safely computes empty quantity inputs',()=>{
 assert.deepEqual(['','',''].map(countValue),[0,0,0]);
 assert.equal(settlementCharge({duvet:countValue(''),small:countValue(''),large:countValue('')}),0);
 assert.equal(countValue('2'),2);
 assert.equal(countValue('-1'),0);
 assert.equal(countValue('foo'),0);
});
test('initial balance, top-up and adjustment can parse valid signed KRW amounts',()=>{
 assert.equal(amount('100000'),100000);
 assert.equal(amount('-15000'),-15000);
 assert.equal(amount('1,000'),1000);
 assert.equal(amount(''),null);
 assert.equal(amount('1.5'),null);
 assert.equal(amount('Infinity'),null);
 assert.equal(amount('9007199254740992'),null);
});
test('settlement panel imports both numeric helpers it calls while rendering and posting',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 const match=source.match(/import\s*\{([^}]+)\}\s*from\s*['"]\.\/settlementMath\.js['"]/);
 assert.ok(match,'SettlementPanel must import settlementMath helpers');
 for(const name of ['countValue','amount'])assert.ok(match[1].split(',').map(x=>x.trim()).includes(name),name+' must be imported');
});
