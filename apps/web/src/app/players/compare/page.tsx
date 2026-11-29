"use client";

import { useTranslations } from 'next-intl'
import React, { Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Container } from "@/components/ui/grid";
import { DesignPageHeader } from "@/components/ui/DesignPageHeader";
import { getCompetition } from "@/lib/competition-seasons";
import { ChartSkeleton, PageSkeleton } from "@/components/ui/Skeleton";

const PlayerComparisonDashboard = dynamic(
  () =>
    import("@/components/players/PlayerComparisonDashboard").then((module) => ({
      default: module.PlayerComparisonDashboard,
    })),
  {
    loading: () => (
      <ChartSkeleton className="h-[640px]" />
    ),
    ssr: false,
  },
);

function CompareContent() {
  const t = useTranslations('Compare')
  const searchParams = useSearchParams();
  const p1Param = searchParams.get("p1");
  const p2Param = searchParams.get("p2");

  const parsedPlayer1Id = p1Param ? Number(p1Param) : undefined;
  const parsedPlayer2Id = p2Param ? Number(p2Param) : undefined;
  const player1Id =
    parsedPlayer1Id && Number.isInteger(parsedPlayer1Id) && parsedPlayer1Id > 0
      ? parsedPlayer1Id
      : undefined;
  const player2Id =
    parsedPlayer2Id && Number.isInteger(parsedPlayer2Id) && parsedPlayer2Id > 0
      ? parsedPlayer2Id
      : undefined;
  const parsedPlayer1TeamId = Number(searchParams.get("p1TeamId"));
  const parsedPlayer2TeamId = Number(searchParams.get("p2TeamId"));
  const player1TeamId =
    Number.isInteger(parsedPlayer1TeamId) && parsedPlayer1TeamId > 0
      ? parsedPlayer1TeamId
      : undefined;
  const player2TeamId =
    Number.isInteger(parsedPlayer2TeamId) && parsedPlayer2TeamId > 0
      ? parsedPlayer2TeamId
      : undefined;

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <DesignPageHeader title={t('title')} description={t('intro')} kicker={
          <Link
            href="/players"
            className="inline-flex items-center gap-1 text-xs font-bold text-design-mute uppercase hover:text-design-fg"
          >
            ← {t('back')}
          </Link>
      } />
      <Container className="py-10">
        <PlayerComparisonDashboard
          initialPlayer1Id={player1Id}
          initialPlayer2Id={player2Id}
          initialPlayer1TeamId={player1TeamId}
          initialPlayer2TeamId={player2TeamId}
          initialCompetition1={getCompetition(searchParams.get('p1Competition') ?? '')?.code}
          initialCompetition2={getCompetition(searchParams.get('p2Competition') ?? '')?.code}
        />
      </Container>
    </div>
  );
}

export default function ComparePlayersPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="detail" />}>
      <CompareContent />
    </Suspense>
  );
}
