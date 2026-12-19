# DINOv2 - the backbone of the camera's room tags

`dino.json` + `dino.bin` are Meta's DINOv2 ViT-S/14 (`facebook/dinov2-small`) in a small format of
our own. `camera/segment.js` reads its weights for the room tags (Labs): with the ADE20K head and
the whole-room position table in `camera/models/segment/`, it names every 14-pixel patch of the
empty-room snapshot - wall, floor, chair, sofa, pool table... - on the same TensorFlow.js engine as
the pose model.

(2026-12-10: it was also the camera's second appearance model, next to OSNet, turning a player's
picture into 384 numbers to recognize them - `camera/dino.js`, run on a 112x224 picture, hence the
16x8 position table still in `dino.json`, which the room tags don't use. Player recognition was
removed - the owner: "not accurate enough for being used" - and `camera/dino.js` with it.)

- Source: https://huggingface.co/facebook/dinov2-small, revision
  `ed25f3a31f01632728cabb09d1542f84ab7b0056` (`model.safetensors`). Licence: Apache-2.0 - a copy
  is in `LICENSE` here. Free for any use, a sold app included. Trained by Meta on general
  pictures (LVD-142M).
- Converted by `convert.py` (needs `numpy`; `onnxruntime` for the check):
  `python convert.py model.safetensors model.onnx <out_dir> reference.json`, the ONNX file being
  https://huggingface.co/onnx-community/dinov2-small `onnx/model.onnx` (only used to check).
  - The position table is resized from the model's own 37x37 grid to 16x8 once, here (bicubic,
    as the model does itself for any other picture size).
  - The big matrices (patch embedding, attention, MLP) are stored as int8 with a float32 scale per
    output column - 22 MB instead of 88; everything else as float32.
- Checked: the conversion's float32 numpy run against onnxruntime - largest difference 9e-5; the
  int8 weights against onnxruntime - cosine similarity 0.9993 between the two outputs.
