# Channel Parser Web 💎

Hugo 요청사항 기반 MVP:

1. 새 채널을 만들어 논의 내용 정리 (Discord API)
2. 웹 링크를 주면 글 내용 추출 + 편집
3. 완성본을 MD/TXT로 반환

## 구성

- `src/server.js` + `public/index.html`: **풀 기능(Local 서버)**
  - Discord 채널 생성 + 링크 파싱 + MD/TXT 결과
- `docs/index.html`: **GitHub Pages 데모(정적)**
  - 링크 파싱 + 편집 + MD/TXT 다운로드
  - 보안상 Discord 채널 생성은 제외

---

## 1) 로컬(풀 기능) 실행

```bash
npm install
cp .env.example .env
# .env 채우기
npm run dev
```

- 접속: `http://localhost:8787`
- 필수 env:
  - `DISCORD_BOT_TOKEN`
  - `DISCORD_GUILD_ID`
- 선택 env:
  - `DISCORD_CATEGORY_ID`

---

## 2) GitHub Pages 배포

`docs/`가 Pages 루트다.
GitHub 저장소 Settings → Pages 에서:
- Source: `Deploy from a branch`
- Branch: `main`
- Folder: `/docs`

배포 URL 예시:
`https://<your-id>.github.io/<repo-name>/`

---

## API (로컬 서버)

### `POST /api/process`

```json
{
  "channelName": "article-summary-0312",
  "link": "https://example.com/article",
  "discussion": "논의 내용...",
  "output": "md"
}
```

응답:

```json
{
  "ok": true,
  "format": "md",
  "channelResult": {
    "ok": true,
    "channelId": "...",
    "channelName": "...",
    "channelUrl": "..."
  },
  "result": "...편집 결과..."
}
```