import { useMemo, useState } from "react";
import { CalendarDays, CalendarClock, Clock, ExternalLink, Minus, Repeat, ThumbsDown, ThumbsUp } from "lucide-react";
import data from "@/data/bugun.json";
import { Link } from "@/components/Nav";
import { cn } from "@/lib/utils";
import { dosyaKaydet } from "@/lib/dosyaKaydet";

const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const GUN = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
function tarihYaz(iso, gunAdi = false, yilGoster = false) {
  const [y, a, g] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, a - 1, g));
  // Bu yıldan farklı bir yıla düşen tarihlerde yılı da yaz ("19 Ocak 2027")
  const yil = yilGoster && y !== new Date().getFullYear() ? ` ${y}` : "";
  return `${g} ${AY[a - 1]}${yil}${gunAdi ? `, ${GUN[t.getUTCDay()]}` : ""}`;
}
function kalanGun(iso) {
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  const [y, a, g] = iso.split("-").map(Number);
  return Math.round((new Date(y, a - 1, g) - bugun) / 86400000);
}

/** Yaklaşan olayları tüm gün etkinlikleri olarak iCalendar (.ics) metnine çevirir. */
function icsUret(olaylar) {
  const kac = (t) => String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, " ");
  const gun = (iso) => iso.replace(/-/g, "");
  const ertesi = (iso) => {
    const [y, a, g] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, a - 1, g + 1)).toISOString().slice(0, 10).replace(/-/g, "");
  };
  const satirlar = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Chip Akademi//Yaklasan olaylar//TR", "CALSCALE:GREGORIAN"];
  olaylar.forEach((o, i) => {
    satirlar.push("BEGIN:VEVENT", `UID:${gun(o.tarih)}-${i}@chip-akademi`, `DTSTAMP:${gun(data.tarih)}T000000Z`,
      `DTSTART;VALUE=DATE:${gun(o.tarih)}`, `DTEND;VALUE=DATE:${ertesi(o.tarih)}`,
      `SUMMARY:${kac(o.baslik)}`, `DESCRIPTION:${kac(`Kaynak: ${o.kaynak}`)}`, ...(o.url ? [`URL:${o.url}`] : []), "END:VEVENT");
  });
  satirlar.push("END:VCALENDAR");
  return satirlar.map(katla).join("\r\n") + "\r\n";
}

/** RFC 5545 §3.1: 75 sekizliden uzun satırları CRLF + boşlukla katlar (UTF-8 karakterlerini bölmeden). */
function katla(satir) {
  const enc = new TextEncoder();
  const parcalar = [];
  let parca = "", boy = 0, sinir = 75;
  for (const c of satir) {
    const n = enc.encode(c).length;
    if (boy + n > sinir) { parcalar.push(parca); parca = ""; boy = 0; sinir = 74; }
    parca += c; boy += n;
  }
  parcalar.push(parca);
  return parcalar.join("\r\n ");
}

const KATEGORI = {
  pozitif: { ad: "Pozitif", renk: "rgb(var(--t-emerald-400))", isaret: 1, Icon: ThumbsUp },
  notr: { ad: "Nötr", renk: "hsl(var(--muted-foreground))", isaret: 0, Icon: Minus },
  negatif: { ad: "Negatif", renk: "rgb(var(--t-red-400))", isaret: -1, Icon: ThumbsDown },
};

export default function Bugun() {
  const hesap = useMemo(() => {
    let ta = 0, ti = 0;
    // Önceki günlerden tekrar eden maddeler puana katılmaz (otomasyon/veri-isle.mjs ile aynı kural).
    for (const m of data.maddeler) { if (m.tekrar) continue; ta += m.agirlik; ti += m.agirlik * KATEGORI[m.kategori].isaret; }
    // Bütün maddeler tekrarsa ağırlık toplamı 0 olur; NaN yerine nötr 50 göster.
    return { puan: ta > 0 ? Math.round(50 + 50 * (ti / ta)) : 50, ta, ti };
  }, []);
  // Geçmişte kalan olayları sayfanın açıldığı güne göre gizle
  const yaklasan = (data.yaklasan || []).filter((o) => kalanGun(o.tarih) >= 0);
  const tekrarSayisi = data.maddeler.filter((m) => m.tekrar).length;
  // Derleme bugünden eskiyse (o gün doğrulanmış yeterli haber yoksa dosya yazılmaz) bunu açıkça göster.
  const derlemeYasi = data.tarih ? -kalanGun(data.tarih) : 0;
  const [suzgec, setSuzgec] = useState("hepsi");
  const [agirlikSirali, setAgirlikSirali] = useState(false);
  const [takvimDurum, setTakvimDurum] = useState(null);
  async function takvimeEkle() {
    const sonuc = await dosyaKaydet(`chip-akademi-yaklasan-${data.tarih}.ics`, icsUret(yaklasan), "text/calendar");
    setTakvimDurum(sonuc.durum === "kaydedildi" ? "Takvim dosyası kaydedildi." : sonuc.durum === "iptal" ? null : sonuc.mesaj);
  }
  const suzulenMaddeler = suzgec === "hepsi" ? data.maddeler : data.maddeler.filter((m) => m.kategori === suzgec);
  // "Önce en etkili": ağırlığa göre azalan, eşitlikte özgün sıra korunur; tekrarlar puana katılmadığı için sona.
  const gorunenMaddeler = agirlikSirali
    ? suzulenMaddeler.map((m, i) => [m, i]).sort(([a, i], [b, j]) => (!!a.tekrar - !!b.tekrar) || ((b.agirlik || 0) - (a.agirlik || 0)) || (i - j)).map(([m]) => m)
    : suzulenMaddeler;
  // Puana katılan maddelerin kategoriye göre sayısı ve ağırlık toplamı
  const dagilim = useMemo(() => {
    const d = { pozitif: { n: 0, w: 0 }, notr: { n: 0, w: 0 }, negatif: { n: 0, w: 0 } };
    for (const m of data.maddeler) { if (m.tekrar || !d[m.kategori]) continue; d[m.kategori].n += 1; d[m.kategori].w += m.agirlik || 0; }
    return d;
  }, []);
  const renk = hesap.puan >= 75 ? "rgb(var(--t-emerald-400))" : hesap.puan >= 60 ? "rgb(var(--t-lime-400))" : hesap.puan >= 45 ? "rgb(var(--t-amber-400))" : "rgb(var(--t-red-400))";

  return (
    <div className="min-h-[80vh]">
      <section className="relative overflow-hidden border-b border-border">
        <div className="relative container mx-auto px-4 py-12">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-primary mb-3"><CalendarDays className="h-3.5 w-3.5" />{data.derlenme}</div>
          {derlemeYasi > 0 && (
            <p className="mb-3 inline-flex items-center gap-1 rounded-sm border border-amber-400/40 px-2 py-0.5 text-xs text-amber-300 ml-3 align-top" data-testid="bugun-eski" title="Bugün sayfası bu gün güncellenemedi; gösterilen içerik daha eski bir derlemeye ait">
              <Clock className="h-3 w-3" aria-hidden="true" />{derlemeYasi} gün önceki derleme
            </p>
          )}
          <h1 className="font-display text-3xl sm:text-[2.5rem] leading-[1.1] font-semibold tracking-[-0.025em] mb-2">Bugün AI dünyası ne konuşuyor?</h1>
        </div>
      </section>

      <section className="container mx-auto px-4 py-10">
        <div className="grid lg:grid-cols-[16rem_1fr] gap-6 items-start">
          <div className="rounded-2xl border border-card-border bg-card p-6 text-center">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Pozitiflik seviyesi</p>
            <p className="font-display font-semibold text-5xl mt-3" style={{ color: renk }}>{hesap.puan}</p>
            <p className="font-mono text-[10px] text-muted-foreground">/ 100</p>
            <p className="font-display font-semibold mt-3" style={{ color: renk }}>{data.puan.etiket}</p>
            <p className="text-xs text-muted-foreground leading-relaxed mt-2">{data.puan.yorum}</p>
            <ul className="mt-3 pt-3 border-t border-card-border grid grid-cols-3 gap-1" aria-label="Kategori dağılımı" data-testid="bugun-dagilim">
              {Object.entries(KATEGORI).map(([anahtar, k]) => (
                <li key={anahtar} className="flex flex-col items-center" title={`${k.ad}: ${dagilim[anahtar].n} madde, toplam ağırlık ${dagilim[anahtar].w}`}>
                  <k.Icon className="h-3.5 w-3.5" style={{ color: k.renk }} aria-hidden="true" />
                  <span className="font-display font-semibold text-lg tabular-nums leading-tight mt-1" style={{ color: k.renk }}>{dagilim[anahtar].n}</span>
                  <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{k.ad}</span>
                  <span className="font-mono text-[9px] text-muted-foreground/80 tabular-nums">ağırlık {dagilim[anahtar].w}</span>
                </li>
              ))}
            </ul>
            {tekrarSayisi > 0 && (
              <p className="text-[11px] text-muted-foreground/80 mt-3 pt-3 border-t border-card-border">
                Önceki günlerden tekrar eden {tekrarSayisi} haber puana katılmadı.
              </p>
            )}
            {data.yontem && (
              <details className="text-left mt-3 pt-3 border-t border-card-border">
                <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">Puan nasıl hesaplandı?</summary>
                <div className="mt-2 space-y-1.5 text-[11px] text-muted-foreground leading-relaxed">
                  {data.yontem.aciklama && <p>{data.yontem.aciklama}</p>}
                  {data.yontem.formul && <p className="font-mono text-foreground/80">{data.yontem.formul}</p>}
                  {data.yontem.isaretler && <p className="font-mono">{data.yontem.isaretler}</p>}
                  <p className="font-mono text-foreground/80 tabular-nums">
                    Σ ağırlık×işaret = {hesap.ti > 0 ? "+" : ""}{hesap.ti} · Σ ağırlık = {hesap.ta} · Puan = {hesap.puan}
                  </p>
                  {data.yontem.uyari && <p className="italic">{data.yontem.uyari}</p>}
                </div>
              </details>
            )}
          </div>
          <div className="space-y-4">
            {data.ozet.map((p, i) => (
              <p key={i} className={cn("leading-relaxed", i===0 ? "text-base text-foreground/90" : "text-sm text-muted-foreground")}>{p}</p>
            ))}
          </div>
        </div>
      </section>

      {yaklasan.length > 0 && (
        <section className="container mx-auto px-4 pb-10" aria-labelledby="yaklasan-baslik">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 id="yaklasan-baslik" className="font-display font-semibold text-xl inline-flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" aria-hidden="true" />Yaklaşan olaylar
            </h2>
            <div className="flex items-center gap-2">
              {takvimDurum && <span className="text-xs text-muted-foreground" role="status">{takvimDurum}</span>}
              <button type="button" onClick={takvimeEkle} data-testid="yaklasan-ics"
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />Takvime ekle (.ics)
              </button>
            </div>
          </div>
          <ol className="rounded-xl border border-card-border bg-card divide-y divide-card-border">
            {yaklasan.map((o, i) => {
              const k = kalanGun(o.tarih);
              return (
                <li key={i} className="flex items-start gap-4 px-5 py-3.5">
                  <div className="w-24 shrink-0">
                    <p className="text-sm font-medium tabular-nums" data-testid="yaklasan-tarih">{tarihYaz(o.tarih, false, true)}</p>
                    <p className={cn("text-xs", k <= 1 ? "text-primary" : "text-muted-foreground")}>
                      {k === 0 ? "bugün" : k === 1 ? "yarın" : `${k} gün sonra`}
                    </p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug">{o.baslik}</p>
                    <a href={o.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mt-1">
                      {o.kaynak} <ExternalLink className="h-3 w-3" aria-hidden="true" /><span className="sr-only"> (yeni sekmede açılır)</span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section className="container mx-auto px-4 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-display font-semibold text-xl">Günün gelişmeleri</h2>
          <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setAgirlikSirali((v) => !v)} aria-pressed={agirlikSirali} data-testid="bugun-agirlik-sirala"
            title="Ağırlığı yüksek maddeleri öne al"
            className={cn("px-2.5 py-1 rounded-md text-xs font-medium border", agirlikSirali ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border hover:text-foreground")}>
            Önce en etkili
          </button>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kategoriye göre süz" data-testid="bugun-suzgec">
            {[["hepsi", "Tümü", data.maddeler.length], ...Object.entries(KATEGORI).map(([a, k]) => [a, k.ad, data.maddeler.filter((m) => m.kategori === a).length])].map(([a, ad, n]) => (
              <button key={a} type="button" onClick={() => setSuzgec(a)} aria-pressed={suzgec === a} disabled={n === 0 && a !== "hepsi"} className={cn("px-2.5 py-1 rounded-md text-xs font-medium border disabled:opacity-40", suzgec === a ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border hover:text-foreground")}>
                {ad} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            ))}
          </div>
          </div>
        </div>
        <div className="space-y-3">
          {gorunenMaddeler.map((m, i) => {
            const k = KATEGORI[m.kategori];
            return (
              <div key={i} className={cn("rounded-xl border border-card-border bg-card p-5", m.tekrar && "opacity-75")}>
                <div className="flex items-start gap-3 mb-2">
                  <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: `color-mix(in srgb, ${k.renk} 12%, transparent)`, color: k.renk }}><k.Icon className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0">
                    <h3 className="font-display font-semibold text-base">{m.baslik}</h3>
                    {m.tekrar && (
                      <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
                        <Repeat className="h-3 w-3" aria-hidden="true" />
                        {tarihYaz(m.tekrar)} tarihinden tekrar, puana katılmadı
                      </p>
                    )}
                    <p className="text-sm text-muted-foreground leading-relaxed mt-1.5">{m.detay}</p>
                    {(m.neden || m.agirlik) && (
                      <p className="text-xs text-muted-foreground/80 leading-relaxed mt-2">
                        <span className="font-medium" style={{ color: k.renk }}>{k.ad}</span>
                        {m.agirlik ? <span className="tabular-nums"> · ağırlık {m.agirlik}/3</span> : null}
                        {m.neden ? <> — {m.neden}</> : null}
                      </p>
                    )}
                  </div>
                </div>
                <a href={m.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground ml-10">
                  {m.kaynak} <ExternalLink className="h-3 w-3" aria-hidden="true" /><span className="sr-only"> (yeni sekmede açılır)</span>
                </a>
              </div>
            );
          })}
        </div>
        <Link href="/haberler" className="mt-5 inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          Önceki günlerin haberleri ve konuya göre süzme → Haberler
        </Link>
      </section>
    </div>
  );
}
