# soccer-analysis

サッカーの試合を記録して分析するWebアプリです。記録は使った端末のブラウザの中だけに保存され、この置き場所には入りません。

「AIで自動記録」を使ったときだけ、選んだ動画がGoogleのGemini APIへ送られます。APIキーは使う人が自分で用意し、その端末の中だけに保存されます。

「控えを保存」で作ったファイルには、メンバーの名前と記録が入ります。ここには置かないでください。

使っているもの: YOLOX (Apache-2.0) / PaddleOCR PP-OCRv4 (Apache-2.0) / ONNX Runtime Web (MIT) / Tailwind CSS (MIT) / Motion (MIT) / Lucide (ISC)
