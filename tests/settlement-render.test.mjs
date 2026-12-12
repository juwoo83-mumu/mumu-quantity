import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {createServer} from 'vite';

// Exercise the actual JSX component. A Vite build alone does not detect
// undefined variables referenced during React's first render.
test('owner settlement screen renders without a reference error',async()=>{
 const server=await createServer({
  configFile:false,
  optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,preTransformRequests:false},
  appType:'custom'
 });
 try{
  const {default:SettlementPanel}=await server.ssrLoadModule('/src/SettlementPanel.jsx');
  const html=renderToString(React.createElement(SettlementPanel,{
   db:{},session:{access_token:''}
  }));
  assert.match(html,/정산관리/);
  assert.match(html,/배송리스트 · 정산대상 숙소/);
  assert.match(html,/당일 오후 1시/);
 }finally{
  await server.close();
 }
});
