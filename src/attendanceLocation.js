// Location permissions belong to the device/browser; the server cannot change
// them. This module never returns a fake location or bypasses the geofence.
export const ATTENDANCE_LOCATION_ACCURACY_LIMIT=120;

export function geolocationFailureMessage(error) {
 const code=Number(error?.code??error?.geoCode??error?.locationCode);
 if(code===1) return '위치 권한이 차단되어 출근할 수 없습니다. 휴대폰 위치를 켜고 브라우저·무무베딩 사이트의 위치 권한을 허용한 뒤 다시 시도해 주세요.';
 if(code===2) return '현재 GPS 위치를 찾을 수 없습니다. 휴대폰 위치와 정확한 위치 사용을 켜고 창가나 실외에서 다시 확인해 주세요.';
 if(code===3) return '위치 확인 시간이 초과되었습니다. 휴대폰 위치·인터넷 연결을 확인하고 다시 시도해 주세요.';
 return '위치 확인에 실패했습니다. 휴대폰 위치 설정과 사이트 권한을 확인해 주세요.';
}

export function locationFailureKind(error) {
 const code=Number(error?.geoCode??error?.locationCode??error?.code);
 return code===1?'denied':code===2?'unavailable':code===3?'timeout':'unknown';
}

export async function currentLocationPermission(nav) {
 // 'unknown' does NOT mean the browser denied access: Safari and embedded
 // browsers may not support the Permissions API for geolocation.
 if(!nav?.permissions?.query)return 'unknown';
 try{
  const result=await nav.permissions.query({name:'geolocation'});
  return ['granted','prompt','denied'].includes(result?.state)?result.state:'unknown';
 }catch{
  return 'unknown';
 }
}

export function locationGuidance(state,issue) {
 if(state==='denied'||issue==='denied')
  return '위치 권한이 차단되어 있습니다. ① 휴대폰 설정 → 위치 켜기 ② 설정 → 앱 → 사용 중인 브라우저(또는 설치한 무무베딩 앱) → 권한 → 위치: 허용, 정확한 위치: 켜기 ③ 브라우저 주소창의 사이트 설정 → 위치: 허용으로 변경한 뒤 페이지를 다시 여세요. 카카오톡 안에서 열었다면 Chrome 또는 삼성 인터넷에서 사이트를 직접 여세요.';
 if(issue==='unavailable'||issue==='timeout'||issue==='accuracy')
  return '휴대폰 위치 및 정확한 위치를 켜고 절전모드를 해제한 뒤 창가·실외에서 다시 확인해 주세요. 회사 출근 가능 반경과 별개로 GPS 정확도 120m 이내가 필요합니다.';
 if(issue==='outside')
  return '출근 허용 반경 밖으로 확인됩니다. 실제 근무지에 있는지와 휴대폰 위치가 정확한지 확인해 주세요. GPS 오차가 크면 정확한 위치를 켜고 다시 검사하세요.';
 if(state==='prompt')
  return '출근하기 또는 위치 다시 확인을 누를 때 나타나는 위치 권한 요청에서 ‘허용’을 선택해 주세요. 반드시 휴대폰의 정확한 위치도 켜 주세요.';
 return '';
}
