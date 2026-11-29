# CPUボイス音声ファイルの置き場所 (M10)

CPUのセリフ音声 (WAV) をここ `assets/voices/` に置くと、対局中に
リーチ・ポン・チー・カン・和了・振り込みの場面で声が鳴ります。
ファイルが無ければ無音のまま (吹き出しだけ出ます)。

## 命名と本数 (全27本)

`<キャラ>_<場面>_<番号>.wav` — 場面は riichi / pon / chi / kan / agari / dealIn

- レン (ren): riichi 2本・pon 1本・chi 1本・kan 1本・agari 2本・dealIn 2本 = 9本
- 葵 (aoi): 同じ構成で 9本
- 龍馬 (ryoma): 同じ構成で 9本

詳しい台本 (セリフ・演技指示・AI Studioでの作り方) は
`goals/three-app-overnight-improvement/files/mahjong-voice-script-ai-studio-20261125.md` を参照。

## 進捗

- レンの9本は生成済み (2026-11-25、AI Studio / Gemini TTS・声は Knox)。
  Macのダウンロードフォルダの `ren_*.wav` をここへ移すとすぐ試せます。
- 葵・龍馬の18本は未生成 (本人の判断待ち)。
- 音量はファイルごとに自動でそろえます (レンの実測 LUFS から目標 -21 LUFS へ)。
  葵・龍馬は生成後に実測して `voices.js` の表へ追記します。
