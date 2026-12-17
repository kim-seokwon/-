// 지도·견적 이미지 도구는 해당 기능을 사용할 때만 다운로드한다.
let mapPromise;
let capturePromise;
export function loadMapLibrary() {
    return mapPromise ||= import('./vendorMapLibrary.js').then(m => m.default).catch(error => {
        mapPromise = null;
        throw error;
    });
}
export function loadCaptureLibrary() {
    return capturePromise ||= import('html2canvas').then(m => m.default).catch(error => {
        capturePromise = null;
        throw error;
    });
}
