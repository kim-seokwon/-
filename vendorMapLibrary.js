import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import iconUrl from 'leaflet/dist/images/marker-icon.png';
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png';
import shadowUrl from 'leaflet/dist/images/marker-shadow.png';

// 번들 파일 경로에서도 기본 핀 이미지가 깨지지 않게 명시한다.
L.Icon.Default.mergeOptions({ iconUrl, iconRetinaUrl, shadowUrl });
export default L;
