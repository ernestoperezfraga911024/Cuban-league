"""Build the Director's public aggregates once for the next confirmed kickoff.

python scripts/director-actions.py history.csv candidates.json director/action-data.mjs

Requires Python 3.10+, NumPy and pandas. Keep inputs outside the repository.
history.csv is the authorized normalized match feed, one row per appearance.
Dates at/cut are Unix seconds, i is a match id, bi is a chronological block,
id the provider's stable player id, mid the matched Mister id. Each historical
base must be the six-factor projection, assuming a start, frozen before cut.
Use the final unmultiplied Mister score and the published decimal rating (sofa).
Include the columns used below. star and eligible mark verified tactical starts.
go excludes penalties, lost and rec indicate 8+ losses and 5+ recoveries,
accuracy is completion in percent. Do not replace unknown events with zero.

candidates.json is a list with mid, club, opp, home, pos, base, day, cut, at, madeAt.
Use the same pre-match base and club codes. The block's cut is the first kickoff,
at the player's fixture kickoff or the block start (Unix seconds or ms).
madeAt is the shared pre-match capture timestamp in Unix milliseconds.
Only aggregate features and conditional predictions leave this process.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

POSITIONS = ("PT", "DF", "MC", "DL")
SIGNALS = {
    "PT": ("saves", "paradas"),
    "CT": ("clr", "despejes efectivos"),
    "LT": ("keypasses", "pases clave"),
    "CA": ("accurate", "centros precisos"),
    "MC": ("tackles", "robos"),
    "MP": ("keypasses", "pases clave"),
    "EX": ("dribbles", "regates completados"),
    "DC": ("target", "tiros a puerta"),
}
RATES = [
    "go", "pen", "ast", "target", "offtarget", "bc", "miss", "keypasses",
    "dribbles", "accurate", "fouls", "suffered", "tackles", "clr", "intercepted",
    "rec", "lost", "steal2", "saves", "accuracy",
]


def validate(ok, message):
    if not ok:
        raise ValueError(message)


def seconds(values):
    values = pd.to_numeric(values, errors="raise")
    validate(values.notna().all() and (values >= 1_000_000_000).all(), "Invalid kickoff")
    return values.where(values < 1_000_000_000_000, values / 1000)


def inputs(history, candidates):
    q = pd.DataFrame(candidates)[["mid", "club", "opp", "home", "pos", "base", "day", "cut", "at", "madeAt"]].copy()
    validate(len(q) and not q.drop(columns="base").isna().any().any(), "Incomplete candidates")
    q["mid"] = q.mid.astype(str)
    q["at"], q["cut"] = seconds(q["at"]), seconds(q.cut)
    validate(q.mid.str.fullmatch("[0-9]+").all() and q.mid.is_unique, "Bad or duplicate Mister id")
    validate(q.day.nunique() == q.cut.nunique() == 1 and (q["at"] >= q.cut).all(), "Mixed candidate blocks")
    validate(q.home.isin([0, 1]).all() and q.pos.isin(POSITIONS).all(), "Position or home flag invalid")
    validate(q.club.ne(q.opp).all() and q.groupby("club")[["opp", "home"]].nunique().le(1).all().all(),
             "Inconsistent opponent")
    q["home"] = q.home.astype(int)
    cutoff = q.cut.iloc[0]
    validate(q.madeAt.nunique() == 1 and 1_000_000_000_000 <= q.madeAt.iloc[0] < 1000 * cutoff,
             "Missing or late pre-match capture")
    captured = q.madeAt.iloc[0] / 1000

    # Use actual dates, including postponed or early fixtures. Exclude the target block.
    f = history[(history.cut < captured) & (history["at"] + 10800 < captured)].copy()
    validate((f.cut <= f["at"]).all() and f.groupby("bi").cut.nunique().eq(1).all()
             and f.groupby("bi").cut.first().is_monotonic_increasing, "Invalid historical blocks")
    identities = f.dropna(subset=["mid", "id"])[["mid", "id"]].drop_duplicates()
    validate(identities.mid.is_unique and identities.id.is_unique, "Ambiguous player identity")
    q["id"] = q.mid.map(identities.set_index("mid").id)
    q = q.dropna(subset=["id", "base"]).sort_values("mid")
    h = f[f.star.eq(1) & f.eligible.eq(1) & f.sofa.notna() & f.minutes.between(1, 100)]
    validate(h.bi.nunique() >= 10 and h.role.isin(SIGNALS).all(), "Insufficient or invalid tactical history")
    validate(h.id.notna().all() and not h.duplicated(["i", "id"]).any(), "Invalid individual start")
    validate(np.isfinite(h[RATES + ["own", "expelled", "gf", "ga"]].to_numpy(dtype=float)).all(),
             "Incomplete actions")
    return h.sort_values(["bi", "i", "club", "id"]), q


def team_rates(h):
    games = h.drop_duplicates(["i", "club"])
    league = games.gf.mean()
    teams = games.groupby("club")
    rates = teams[["gf", "ga"]].sum().add(league * 5).div(teams.size() + 5, axis=0)
    return {club: (gf, ga) for club, gf, ga in rates.itertuples()}, (league, league)


def features(history, current):
    # Only preceding blocks can contribute means, including means by role.
    h = history.sort_values(["at", "i"])
    team, fallback = team_rates(h)
    prior = {role: row.to_numpy() for role, row in h.groupby("role")[RATES].mean().iterrows()}
    players = dict(tuple(h.groupby("id")))
    for player in current.itertuples():
        s = players.get(player.id)
        if s is None or len(s) < 2:
            continue
        role = s.tail(5).role.iloc[::-1].value_counts().idxmax()
        recent = s.tail(8)
        ref = prior[role]
        # Four starts of shrinkage, by minutes for counts and by games for rates.
        values = (recent[RATES].sum().to_numpy() + 4 * ref) / (recent.minutes.clip(0, 90).sum() / 90 + 4)
        for k in ["accuracy", "rec", "lost"]:
            j = RATES.index(k)
            values[j] = (recent[k].sum() + 4 * ref[j]) / (len(recent) + 4)
        gf, ga = team.get(player.club, fallback)
        rival_gf, rival_ga = team.get(player.opp, fallback)
        common = [
            player.base, player.home, np.log1p(len(s)), s.minutes.mean(),
            *(int(player.pos == p) for p in POSITIONS),
            gf, ga, rival_gf, rival_ga,
            rival_gf * int(player.pos in ("PT", "DF")),
            rival_ga * int(player.pos in ("MC", "DL")),
            *(int(role == p) for p in SIGNALS),
        ]
        yield player, s, role, common, values - ref


def residuals(x, y, future):
    # The training fold alone determines scale and the ridge coefficients.
    mean = x.mean(0)
    sd = x.std(0)
    sd[sd < 1e-9] = 1
    z = (x - mean) / sd
    beta = np.linalg.solve(z.T @ z + np.eye(z.shape[1]) * 0.25 * len(y), z.T @ (y - y.mean()))
    prediction = y.mean() + ((future - mean) / sd) @ beta
    # A change of fixture with fixed player history only varies six columns.
    # Store the slopes on the original scale, including the base outside the residual.
    slopes = (beta / sd)[[0, 1, 10, 11, 12, 13]]
    slopes[0] += 1
    return prediction, np.round(slopes, 10).tolist()

def profile(p, s, role, context, actions):
    points = s.mister.dropna()
    clean = s[(s.minutes >= 60) & ((s.go + s.pen + s.ast + s.own + s.expelled) == 0)].mister.dropna()
    key, label = SIGNALS[role]
    return dict(
        club=p.club, opp=p.opp, home=bool(p.home), pos=p.pos, base=round(p.base, 8),
        context=round(p.base + context, 8), actions=round(p.base + actions, 8),
        role=role, n=len(s), minutes=int(s.minutes.sum()), pointsN=len(points),
        avg=round(points.mean(), 3) if len(points) else None, cleanN=len(clean),
        cleanAvg=round(clean.mean(), 3) if len(clean) >= 3 else None,
        five=round(points.ge(5).mean(), 5) if len(points) >= 6 else None,
        signal=dict(key=key, label=label, mean=round(s[key].mean(), 3), total=int(s[key].sum()), n=len(s)),
        stats={k: round(s[k].mean(), 3) for k in
               ("go", "pen", "ast", "target", "keypasses", "dribbles", "fouls", "suffered", "tackles", "clr", "saves")},
    )


def build(history, candidates, season):
    h, q = inputs(history, candidates)
    train, target, extra = [], [], []
    for block, group in h.groupby("bi"):
        if block < 4:
            continue
        hist = h[(h.bi < block) & (h["at"] + 10800 < group.cut.iloc[0])]
        if hist.empty:
            continue
        validate(not hist.i.isin(group.i).any(), "Match crosses the training boundary")
        rows = group.dropna(subset=["mister", "base", "pos"])
        for player, _, _, common, rates in features(hist, rows):
            train.append(common)
            target.append(player.mister - player.base)
            extra.append(rates)
    validate(len(train) >= 200, "Insufficient training examples")
    future = list(features(h, q))
    validate(len(future), "No eligible candidates")
    x, y = np.array(train), np.array(target)
    xf = np.array([row[3] for row in future])
    context, c = residuals(x, y, xf)
    actions, a = residuals(np.c_[x, extra], y, np.c_[xf, np.array([row[4] for row in future])])
    clubs, _ = team_rates(h)
    model = dict(teams={k: [round(v, 10) for v in row] for k, row in clubs.items()}, context=c, actions=a)
    players = {p.mid: profile(p, s, role, context[i], actions[i])
               for i, (p, s, role, _, _) in enumerate(future)}
    return dict(season=season, day=int(q.day.iloc[0]), cut=int(q.cut.iloc[0] * 1000), generatedAt=int(q.madeAt.iloc[0]),
                starts=len(h), matches=int(h.i.nunique()), training=len(train), model=model, players=players)


def module(data):
    def encode(x):
        return json.dumps(x, ensure_ascii=False, allow_nan=False, separators=(",", ":"))

    header = encode({k: v for k, v in data.items() if k != "players"})[:-1]
    lines = [encode(k) + ":" + encode(v) for k, v in data["players"].items()]
    return ("// Generated by scripts/director-actions.py. Aggregate projections only.\n"
            + "export const actionData = " + header + ',"players":{\n' + ",\n".join(lines) + "\n}};\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("history", type=Path)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--season", default="2026-27")
    args = parser.parse_args()
    data = build(pd.read_csv(args.history, dtype={"id": str, "mid": str}),
                 json.loads(args.candidates.read_text(encoding="utf-8-sig")), args.season)
    args.output.write_text(module(data), encoding="utf-8", newline="\n")
    print(f"J{data['day']} • {len(data['players'])} players • {data['training']} training rows")
