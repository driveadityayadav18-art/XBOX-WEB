import { useEffect, useState } from "react";
import { Check, Close } from "./Icons";

const PLATFORMS = [
  { id: "xbox", label: "Xbox Series X|S" },
  { id: "pc", label: "Windows PC" },
];

const FINISHES = [
  { id: "obsidian", label: "Obsidian", swatch: "#17191c" },
  { id: "volt", label: "Volt trim", swatch: "#c4ec1d" },
];

export default function ReserveDialog({
  open,
  count,
  onClose,
  onReserve,
}: {
  open: boolean;
  count: number;
  onClose: () => void;
  onReserve: (finish: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [platform, setPlatform] = useState("xbox");
  const [finish, setFinish] = useState("volt");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (open) {
      setDone(false);
      setErr("");
    }
  }, [open]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setErr("Enter a valid email so we can hold your unit.");
      return;
    }
    setErr("");
    onReserve(finish);
    setDone(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#dfe4e7]/75"
      onClick={onClose}
      role="dialog"
      aria-modal
      aria-label="Reserve Xbox Series A"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[440px] rounded-[26px] bg-[#f6f6f2] p-8 shadow-[0_30px_80px_-20px_rgba(20,30,40,0.35)] border border-white/70"
        style={{ animation: "shimmer-in .45s cubic-bezier(.2,.7,.2,1) both" }}
      >
        <button onClick={onClose} aria-label="Close" className="absolute right-5 top-5 grid h-8 w-8 place-items-center rounded-full text-black/60 hover:bg-black/5">
          <Close />
        </button>

        {!done ? (
          <form onSubmit={submit}>
            <p className="text-[11px] uppercase tracking-[0.16em] text-black/45">Reserve · Limited first run</p>
            <h3 className="serif mt-2 text-[34px] leading-[1.05]">Xbox Series A — $189</h3>
            <p className="mt-3 text-[14px] leading-relaxed text-black/60">
              Hold a unit with no payment today. We’ll email you when your controller ships.
            </p>

            <div className="mt-5">
              <p className="text-[11px] uppercase tracking-[0.12em] text-black/45">Platform</p>
              <div className="mt-2 flex gap-2.5">
                {PLATFORMS.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => setPlatform(p.id)}
                    className={`flex-1 rounded-2xl border px-3.5 py-2.5 text-center text-[13px] font-medium transition ${
                      platform === p.id ? "border-black bg-white text-[#111214]" : "border-black/10 text-black/65 hover:border-black/30"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 flex gap-3">
              {FINISHES.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  onClick={() => setFinish(f.id)}
                  className={`flex flex-1 items-center gap-3 rounded-2xl border px-4 py-3 text-left text-[13px] transition ${
                    finish === f.id ? "border-black bg-white" : "border-black/10 hover:border-black/30"
                  }`}
                >
                  <span className="h-5 w-5 rounded-full border border-black/10" style={{ background: f.swatch }} />
                  {f.label}
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-2xl border border-black/10 bg-white/60 px-4 py-3 text-[12.5px] text-black/65">
              <div className="flex items-center justify-between font-medium text-[#111214]">
                <span>Includes braided USB-C cable &amp; carrying case</span>
                <span>$189</span>
              </div>
            </div>

            <label className="mt-5 block text-[12px] text-black/55" htmlFor="rv-email">
              Email
            </label>
            <input
              id="rv-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="mt-1.5 w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-[15px] outline-none transition focus:border-black"
            />
            {err && <p className="mt-2 text-[12.5px] text-[#b3382f]">{err}</p>}

            <button type="submit" className="mt-6 w-full rounded-full bg-[#14181b] py-3.5 text-[14px] font-medium text-white! transition hover:bg-black active:scale-[0.99]">
              Confirm reservation
            </button>
            {count > 0 && <p className="mt-3 text-center text-[12px] text-black/45">{count} already in your bag</p>}
          </form>
        ) : (
          <div className="py-4 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#14181b] text-[#c9f000]">
              <Check size={26} />
            </div>
            <h3 className="serif mt-5 text-[30px] leading-tight">You’re on the list.</h3>
            <p className="mx-auto mt-3 max-w-[300px] text-[14px] leading-relaxed text-black/60">
              Series A ({PLATFORMS.find((p) => p.id === platform)?.label} · {FINISHES.find((f) => f.id === finish)?.label}) is reserved for {email}.
            </p>
            <button onClick={onClose} className="mt-6 rounded-full border border-black/15 px-6 py-2.5 text-[13px] hover:bg-black/5">
              Back to the page
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
