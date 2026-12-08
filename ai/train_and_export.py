"""Trains the computer player's macro policy (story 12) by imitation and exports ai/rts_bot.onnx.

Data: JSON lines from tools/ai/record.mjs, {o: observation, m: mask 0/1, a: teacher action} (ai/ai_schema.json order).
Model: MLP observation -> 64 -> 64 -> actions, ReLU, Softmax output. Trained on all logits (the bot masks at play time),
with class weights (inverse frequency ** --weight-power, capped) so the rare actions are not drowned by `wait`.
Export: opset 17, input `observation` [1, N], output `action_probs` [1, A], fixed batch 1 (Unity Sentis friendly).

    tools/ai/.venv/bin/python ai/train_and_export.py tools/ai/data/*.jsonl
"""
import argparse
import json
import os
import random

import numpy as np
import onnx
import torch
from torch import nn

HERE = os.path.dirname(os.path.abspath(__file__))


def load(paths):
    obs, masks, acts = [], [], []
    for p in paths:
        with open(p) as f:
            for line in f:
                if line.strip():
                    r = json.loads(line)
                    obs.append(r["o"]); masks.append(r["m"]); acts.append(r["a"])
    return np.array(obs, np.float32), np.array(masks, np.bool_), np.array(acts, np.int64)


class Policy(nn.Module):
    def __init__(self, n_in, n_out, hidden=64):
        super().__init__()
        self.body = nn.Sequential(nn.Linear(n_in, hidden), nn.ReLU(), nn.Linear(hidden, hidden), nn.ReLU(), nn.Linear(hidden, n_out))

    def forward(self, x):  # the exported graph: probabilities
        return torch.softmax(self.body(x), dim=-1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="+")
    ap.add_argument("--epochs", type=int, default=60)
    ap.add_argument("--weight-power", type=float, default=0.5)
    ap.add_argument("--weight-cap", type=float, default=8.0)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--out", default=os.path.join(HERE, "rts_bot.onnx"))
    a = ap.parse_args()
    random.seed(a.seed); np.random.seed(a.seed); torch.manual_seed(a.seed)

    schema = json.load(open(os.path.join(HERE, "ai_schema.json")))
    schema["actions"] = [x["name"] for x in schema["actions"]]
    n_in, n_out = len(schema["observation"]), len(schema["actions"])
    X, M, Y = load(a.data)
    assert X.shape[1] == n_in and M.shape[1] == n_out, f"data {X.shape[1]}/{M.shape[1]} vs schema {n_in}/{n_out}: re-record"
    assert M[np.arange(len(Y)), Y].all(), "a teacher action the mask forbids"
    idx = np.random.permutation(len(Y)); cut = int(len(Y) * 0.9)
    tr, te = idx[:cut], idx[cut:]

    counts = np.bincount(Y[tr], minlength=n_out).astype(np.float64)
    w = np.where(counts > 0, (counts.sum() / np.maximum(counts, 1) / n_out) ** a.weight_power, 0.0)
    w = np.minimum(w / w[Y[tr]].mean(), a.weight_cap)
    print("actions", {schema["actions"][i]: int(c) for i, c in enumerate(counts)})

    net = Policy(n_in, n_out)
    opt = torch.optim.Adam(net.parameters(), lr=2e-3)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.epochs)
    lossf = nn.CrossEntropyLoss(weight=torch.tensor(w, dtype=torch.float32))
    Xt, Mt, Yt = torch.tensor(X), torch.tensor(M), torch.tensor(Y)

    def logits(ix):  # all actions compete in training: the model itself learns to keep invalid ones near 0 (robust in float32)
        return net.body(Xt[ix])

    def masked(ix):  # as the bot plays: invalid actions masked
        return net.body(Xt[ix]).masked_fill(~Mt[ix], -1e9)

    for ep in range(a.epochs):
        net.train()
        perm = torch.tensor(tr[np.random.permutation(len(tr))])
        for b in range(0, len(perm), 512):
            ix = perm[b:b + 512]
            loss = lossf(logits(ix), Yt[ix])
            opt.zero_grad(); loss.backward(); opt.step()
        sched.step()
        if ep % 10 == 9 or ep == a.epochs - 1:
            net.eval()
            with torch.no_grad():
                pred = masked(torch.tensor(te)).argmax(-1).numpy()
            print(f"epoch {ep + 1} loss {loss.item():.4f} holdout accuracy {(pred == Y[te]).mean():.4f}")

    print("holdout per action (accuracy, n):")
    for i, name in enumerate(schema["actions"]):
        s = Y[te] == i
        if s.any():
            print(f"  {name:20s} {(pred[s] == i).mean():.3f} {int(s.sum())}")

    net.eval()
    torch.onnx.export(net, torch.zeros(1, n_in), a.out, input_names=["observation"], output_names=["action_probs"],
                      opset_version=17, do_constant_folding=True)
    m = onnx.load(a.out)
    onnx.checker.check_model(m)
    print("ops", sorted({n.op_type for n in m.graph.node}), "->", a.out, os.path.getsize(a.out), "bytes")


if __name__ == "__main__":
    main()
