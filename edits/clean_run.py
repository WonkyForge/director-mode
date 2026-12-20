"""Runs inside the voice clean-up's own Python (see clean.py): clean_run.py in.wav out.wav strength model_folder"""
import sys, types, pathlib

# the tool asks for a training part (deepspeed) it never uses when cleaning; give it empty stand-ins
for name, attrs in (("deepspeed", {"DeepSpeedConfig": type("DeepSpeedConfig", (), {})}), ("deepspeed.accelerator", {"get_accelerator": lambda: None}),
                    ("deepspeed.runtime", {}), ("deepspeed.runtime.engine", {"DeepSpeedEngine": type("DeepSpeedEngine", (), {})}),
                    ("deepspeed.runtime.utils", {"clip_grad_norm_": lambda *a, **k: None})):
    if name not in sys.modules:
        m = types.ModuleType(name)
        m.__dict__.update(attrs)
        sys.modules[name] = m

import torch, soundfile as sf  # noqa: E402
from resemble_enhance.enhancer.inference import enhance  # noqa: E402

src, out, strength, model = sys.argv[1], sys.argv[2], float(sys.argv[3]), pathlib.Path(sys.argv[4])
w, sr = sf.read(src, dtype="float32")
if w.ndim > 1:
    w = w.mean(1)
# cpu on purpose: on the Mac's graphics chip this tool gives near-silent sound (found 2026-12-19)
e, nsr = enhance(torch.from_numpy(w), sr, "cpu", nfe=64, solver="midpoint", lambd=strength, tau=0.5, run_dir=model)
sf.write(out, e.numpy(), nsr)
print("OK", nsr)
