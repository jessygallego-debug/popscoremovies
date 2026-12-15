import type { StreamingOffer } from "@/lib/tmdb";

export default function StreamingOfferLabels({ offers }: { offers: StreamingOffer[] }) {
  return (["subscription", "rent-buy"] as const).map(payment => {
    const providers = [...new Set(offers.filter(offer => offer.payment === payment).map(offer => offer.providerName))];
    if (!providers.length) return null;
    return (
      <span key={payment} className="block">
        <strong>{payment === "subscription" ? "Included with subscription" : "Rent or buy"}</strong> · {providers.join(", ")}
      </span>
    );
  });
}
