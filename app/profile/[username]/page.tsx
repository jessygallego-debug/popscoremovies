import type { Metadata } from "next";
import ProfileTabs from "@/app/components/profile-tabs";
import styles from "@/app/components/profile-tabs.module.css";
import SiteHeader from "@/app/components/site-header";
import { getPublicProfileForSeo } from "@/lib/seo-data";
import { absoluteUrl } from "@/lib/site-url";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const profile = await getPublicProfileForSeo(username);
  const displayUsername = profile?.username ?? username;
  const title = `@${displayUsername} PopFile`;
  const description = `See @${displayUsername}'s PopScore profile, favorite movie genres, ratings, watch activity, and fan reviews.`;
  const canonical = absoluteUrl(
    `/profile/${encodeURIComponent(displayUsername)}`
  );

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    openGraph: {
      title,
      description,
      type: "profile",
      url: canonical,
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;

  return (
    <main className="min-h-screen bg-background px-3 py-4 text-foreground sm:px-6 lg:px-8">
      <section className="mx-auto max-w-[1800px]">
        <div className={styles.profileHeader}>
          <SiteHeader showSearch />
        </div>
        <div className="mt-4 sm:mt-6">
          <ProfileTabs username={username} />
        </div>
      </section>
    </main>
  );
}
