# 여행플래너 (오사카 공유 여행 플래너)

일행과 함께 쓰는 여행 플래너입니다. 갈 곳 리스트와 일차별 일정을 실시간으로 공유합니다. 거리는 모두 직선거리입니다.

- 배포: GitHub Pages, 빌드 없음
- 화면: `mobile.js`와 `mobile.css`. PC에서도 같은 화면이 가운데에 폭 430px로 나옵니다. 저장, 공유, 장소 검색은 `app.js`.
- 장소 사진: `sw.js`가 한 번 받은 구글 사진을 기기에서 하루 동안 다시 씁니다(부를 때마다 요금이 붙음). 하루 한도를 넘으면 한 시간 동안 아이콘만 보여 줍니다.
- 시험: `node logic.test.mjs`, `node naver.test.mjs`, `node sw.test.mjs`
- 데이터: Supabase (Realtime, 익명 로그인 + 여행별 초대 PIN)
- 장소 검색: 여행지가 한국이면 네이버 지역 검색(`supabase/functions/namba-naver-places`, 키는 Supabase 비밀값), 그 밖은 Google Places. 여행지 고르기는 모두 Google
- `config.local.js`, `supabase.local.js`는 브라우저용 공개 키만 담습니다. Google Maps 키는 허용 사이트(리퍼러)로 제한해서 씁니다.
