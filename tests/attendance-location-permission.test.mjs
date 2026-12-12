import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geolocationFailureMessage,locationFailureKind,currentLocationPermission,locationGuidance,ATTENDANCE_LOCATION_ACCURACY_LIMIT} from '../src/attendanceLocation.js';

test('browser denial, GPS missing and timeout each have distinct actionable errors',()=>{
 assert.match(geolocationFailureMessage({code:1}),/권한이 차단/);
 assert.match(geolocationFailureMessage({code:1}),/사이트/);
 assert.match(geolocationFailureMessage({code:2}),/정확한 위치/);
 assert.match(geolocationFailureMessage({code:3}),/시간이 초과/);
 assert.equal(locationFailureKind({geoCode:1}),'denied');
 assert.equal(locationFailureKind({geoCode:2}),'unavailable');
 assert.equal(locationFailureKind({geoCode:3}),'timeout');
 assert.equal(locationFailureKind(new Error('other')),'unknown');
});

test('permission API states are hints, never mandatory (Samsung Internet, Safari, embedded browser)',async()=>{
 assert.equal(await currentLocationPermission({}),'unknown');
 assert.equal(await currentLocationPermission({permissions:{query:async()=>({state:'denied'})}}),'denied');
 assert.equal(await currentLocationPermission({permissions:{query:async()=>({state:'prompt'})}}),'prompt');
 assert.equal(await currentLocationPermission({permissions:{query:async()=>({state:'granted'})}}),'granted');
 assert.equal(await currentLocationPermission({permissions:{query:async()=>{throw Error('unsupported')}}}),'unknown');
});

test('denied location shows actionable app and site permission steps; in-app browser caution',()=>{
 const message=locationGuidance('denied','');
 for(const required of ['설정','브라우저','정확한 위치','사이트 설정','Chrome','삼성 인터넷'])assert.ok(message.includes(required),required);
 assert.match(locationGuidance('prompt',''),/허용/);
 assert.match(locationGuidance('unknown','accuracy'),/120m/);
 assert.match(locationGuidance('unknown','outside'),/근무지/);
 assert.equal(locationGuidance('granted',''),'');
});

const app=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
test('click invokes actual native geolocation without fake coordinates or attendance bypass',()=>{
 assert.match(app,/navigator\.geolocation\.getCurrentPosition/);
 assert.match(app,/enableHighAccuracy:true,timeout:18000,maximumAge:0/);
 assert.match(app,/error\.geoCode=e\.code/);
 assert.match(app,/const pos=await readLocation\(\)/);
 assert.match(app,/locationGuidance\(geoPermission,locationIssue\)/);
 assert.match(app,/위치 권한·GPS 다시 확인/);
 assert.match(app,/확인만으로 출근 기록이 등록되지는 않습니다/);
 assert.match(app,/db\.rpc\('clock_in_attendance'/);
 assert.match(app,/dist>workplace\.radius_m\+Math\.min\(pos\.accuracy,30\)/);
 assert.equal(ATTENDANCE_LOCATION_ACCURACY_LIMIT,120);
 assert.doesNotMatch(app,/mockLocation|fakeGps|skipGeofence/);
});

test('location permission refreshes on focus and visible-tab return, and secure origin required',()=>{
 assert.match(app,/currentLocationPermission\(navigator\)/);
 assert.match(app,/window\.addEventListener\('focus',refresh\)/);
 assert.match(app,/document\.addEventListener\('visibilitychange',onVisibility\)/);
 assert.match(app,/if\(!window\.isSecureContext\)/);
});
