import { Crown, Scissors, Sparkles, Star } from "lucide-react";
import Image from "next/image";

type Props = { customerName?: string; stamps?: number; goal?: number; shopName?: string; rewardName?: string; logoUrl?: string | null; icon?: string | null };

export function LoyaltyCard({ customerName = "Preview customer", stamps = 0, goal = 10, shopName = "Your shop", rewardName = "Free haircut", logoUrl, icon }: Props) {
  const visibleStamps = Math.min(stamps, goal);
  const BrandIcon = icon === "star" ? Star : icon === "crown" ? Crown : icon === "sparkles" ? Sparkles : Scissors;
  return (
    <section className="loyalty-card">
      <div className="loyalty-card-head">
        <div className="loyalty-brand"><div className={`loyalty-mark${logoUrl ? " has-logo" : ""}`}>{logoUrl ? <Image src={logoUrl} alt="" width={34} height={34} unoptimized style={{ objectFit: "contain" }}/> : <BrandIcon size={17}/>}</div><span>{shopName}</span></div>
        <span className="loyalty-tier">Regulars club</span>
      </div>
      <div className="loyalty-main">
        <div><div className="loyalty-kicker">Good to see you again</div><h3>{customerName}</h3></div>
        <div className="loyalty-count"><strong>{visibleStamps}<span>/{goal}</span></strong><small>visits</small></div>
      </div>
      <div className="stamp-grid" aria-label={`${visibleStamps} of ${goal} loyalty stamps earned`}>
        {Array.from({ length: goal }, (_, i) => <div key={i} className={`stamp ${i < visibleStamps ? "earned" : ""}`}>{i < visibleStamps ? <Scissors size={13}/> : <span>{String(i + 1).padStart(2, "0")}</span>}</div>)}
      </div>
      <div className="loyalty-foot"><span>{visibleStamps >= goal ? `${rewardName} ready` : `${goal - visibleStamps} visits until ${rewardName}`}</span><span className="loyalty-spark">Reward card</span></div>
    </section>
  );
}
