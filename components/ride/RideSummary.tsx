import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatTime } from '@/components/ride/formatTime';
import { HUD, HUD_MONO } from '@/constants/hud';
import { formatPatternKey } from '@/game/effortSets';
import type { RideSession } from '@/hooks/useRideSession';

type Props = {
  session: RideSession;
  onDone: () => void;
};

/**
 * What the ride came to. Shown in place of the HUD once the reducer has ended,
 * and gated behind the crack confirmation so the rider settles the label before
 * anything is written.
 */
export function RideSummary({ session, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const {
    state,
    mode,
    elapsedSec,
    pausedSec,
    totals,
    matchesBurned,
    setResults,
    newPRs,
    cracked,
    completed,
    needsCrackConfirmation,
    commitStatus,
    commitError,
    confirmCrack,
    retryCommit,
  } = session;

  if (needsCrackConfirmation) {
    return (
      <CrackConfirmation
        atElapsedSec={state.crackAtElapsedSec}
        onAnswer={confirmCrack}
      />
    );
  }

  if (mode === 'ftpRamp') {
    return (
      <FtpRampSummary
        session={session}
        onDone={onDone}
        insetsBottom={insets.bottom}
      />
    );
  }

  return (
    <ScrollView
      // The card is already inset below the notch by the screen, so only the
      // home indicator needs accounting for here.
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insets.bottom + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <Text style={styles.kicker}>
          {completed ? 'Ride complete' : 'Ended early'}
        </Text>
        <Text style={styles.theme}>{state.stage.theme}</Text>
      </View>

      <View
        style={[styles.verdict, cracked ? styles.verdictCracked : styles.verdictClean]}
      >
        <Text style={[styles.verdictText, cracked && styles.verdictTextCracked]}>
          {cracked ? 'You cracked' : 'Held it together'}
        </Text>
      </View>

      <View style={styles.grid}>
        <Stat label="Total time" value={formatTime(elapsedSec)} />
        <Stat label="Avg power" value={`${totals.avgWatts}`} unit="W" />
        <Stat label="Max power" value={`${totals.maxWatts}`} unit="W" />
        <Stat label="Matches" value={`${matchesBurned}`} />
      </View>

      <View style={styles.block}>
        <View style={styles.blockHeader}>
          <Text style={styles.blockLabel}>On target</Text>
          <Text style={styles.blockValue}>
            {Math.round(totals.timeInZonePct)}%
          </Text>
        </View>
        <View style={styles.track}>
          <View
            style={[styles.fill, { width: `${Math.min(totals.timeInZonePct, 100)}%` }]}
          />
        </View>
        <Text style={styles.note}>
          {formatTime(totals.timeInZoneSec)} of {formatTime(totals.ridingSec)} ridden
          {pausedSec >= 1 ? ` · ${formatTime(pausedSec)} paused` : ''}
        </Text>
      </View>

      <View style={styles.block}>
        <Text style={styles.blockLabel}>Efforts</Text>
        {setResults.length === 0 ? (
          <Text style={styles.note}>
            No effort set was finished, so nothing was recorded.
          </Text>
        ) : (
          setResults.map((result, index) => (
            <View key={`${result.patternKey}-${index}`} style={styles.effortRow}>
              <Text style={styles.effortKey}>
                {formatPatternKey(result.patternKey)}
              </Text>
              <Text style={styles.effortWatts}>{result.avgWatts} W</Text>
              {result.isNewPR ? (
                <Text style={styles.prBadge}>PR</Text>
              ) : (
                <View style={styles.prSpacer} />
              )}
            </View>
          ))
        )}
        {newPRs.length > 0 ? (
          <Text style={styles.prNote}>
            {newPRs.length === 1
              ? '1 new personal record'
              : `${newPRs.length} new personal records`}
          </Text>
        ) : null}
      </View>

      <View style={styles.footer}>
        <SaveStatus
          status={commitStatus}
          error={commitError}
          onRetry={retryCommit}
          savedLabel="Saved to your records"
        />
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Done</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function FtpRampSummary({
  session,
  onDone,
  insetsBottom,
}: {
  session: RideSession;
  onDone: () => void;
  insetsBottom: number;
}) {
  const {
    elapsedSec,
    totals,
    ftpResult,
    previousFtp,
    commitStatus,
    commitError,
    retryCommit,
  } = session;

  const ftp = ftpResult?.ftp ?? null;
  const peak = ftpResult?.peakOneMinAvg ?? null;
  const delta =
    ftp != null && previousFtp != null ? ftp - previousFtp : null;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insetsBottom + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <Text style={styles.kicker}>FTP Ramp Test</Text>
        <Text style={styles.theme}>
          {ftp != null ? 'New FTP' : 'No FTP saved'}
        </Text>
      </View>

      {ftp != null ? (
        <View style={styles.ftpHero}>
          <Text style={styles.ftpValue}>{ftp}</Text>
          <Text style={styles.ftpUnit}>W</Text>
        </View>
      ) : (
        <Text style={styles.promptBody}>
          Finish at least one full 1-minute ramp step to calculate FTP.
        </Text>
      )}

      {delta != null ? (
        <Text style={styles.prNote}>
          {delta === 0
            ? `Unchanged from ${previousFtp}W`
            : delta > 0
              ? `+${delta}W from ${previousFtp}W`
              : `${delta}W from ${previousFtp}W`}
        </Text>
      ) : null}

      <View style={styles.grid}>
        <Stat label="Total time" value={formatTime(elapsedSec)} />
        <Stat
          label="Peak 1-min"
          value={peak != null ? `${peak}` : '--'}
          unit={peak != null ? 'W' : undefined}
        />
        <Stat label="Avg power" value={`${totals.avgWatts}`} unit="W" />
        <Stat label="Max power" value={`${totals.maxWatts}`} unit="W" />
      </View>

      <View style={styles.footer}>
        <SaveStatus
          status={commitStatus}
          error={commitError}
          onRetry={retryCommit}
          savedLabel={
            ftp != null ? 'FTP saved to your profile' : 'Test recorded'
          }
        />
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Done</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>
        {value}
        {unit ? <Text style={styles.statUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

function SaveStatus({
  status,
  error,
  onRetry,
  savedLabel = 'Saved to your records',
}: {
  status: RideSession['commitStatus'];
  error: string | null;
  onRetry: () => void;
  savedLabel?: string;
}) {
  if (status === 'saved') {
    return <Text style={styles.note}>{savedLabel}</Text>;
  }
  if (status === 'error') {
    return (
      <View style={styles.errorRow}>
        <Text style={styles.error} numberOfLines={2}>
          {error ?? 'Could not save this ride'}
        </Text>
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry saving this ride"
          hitSlop={8}
        >
          <Text style={styles.retry}>Retry</Text>
        </Pressable>
      </View>
    );
  }
  return <Text style={styles.note}>Saving…</Text>;
}

/**
 * The safety net for the ride they finished but soft-pedalled through. The
 * detector cannot tell a blow-up from a conversation, so the rider gets the
 * final word — and the moment is named so they can actually remember it.
 */
function CrackConfirmation({
  atElapsedSec,
  onAnswer,
}: {
  atElapsedSec: number | null;
  onAnswer: (cracked: boolean) => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.prompt, { paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.kicker}>One question</Text>
      <Text style={styles.promptTitle}>
        {atElapsedSec != null
          ? `You dropped off target at ${formatTime(atElapsedSec)}.`
          : 'You dropped off target during a work interval.'}
      </Text>
      <Text style={styles.promptBody}>
        Was that you blowing up, or just a break? This only changes how your ride
        is labelled.
      </Text>

      <View style={styles.promptActions}>
        <Pressable
          onPress={() => onAnswer(true)}
          accessibilityRole="button"
          style={styles.promptPrimary}
        >
          <Text style={styles.promptPrimaryText}>I blew up</Text>
        </Pressable>
        <Pressable
          onPress={() => onAnswer(false)}
          accessibilityRole="button"
          style={styles.promptSecondary}
        >
          <Text style={styles.promptSecondaryText}>Just a break</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 24,
    gap: 18,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  theme: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  verdict: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  verdictClean: {
    borderColor: 'rgba(245,197,24,0.35)',
    backgroundColor: 'rgba(245,197,24,0.10)',
  },
  verdictCracked: {
    borderColor: 'rgba(255,107,61,0.4)',
    backgroundColor: 'rgba(255,107,61,0.12)',
  },
  verdictText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.accent,
    textTransform: 'uppercase',
  },
  verdictTextCracked: {
    color: HUD.over,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  statLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  statValue: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  statUnit: {
    fontSize: 14,
    fontWeight: '400',
    color: HUD.muted,
  },
  block: {
    gap: 8,
  },
  blockHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  blockLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  blockValue: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.accent,
  },
  track: {
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.10)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: HUD.accent,
  },
  note: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
  effortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.sunken,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  effortKey: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 13,
    color: HUD.text,
  },
  effortWatts: {
    fontSize: 17,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  prBadge: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.ink,
    backgroundColor: HUD.accent,
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 3,
    minWidth: 30,
    textAlign: 'center',
  },
  prSpacer: {
    minWidth: 30,
  },
  prNote: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.accent,
  },
  footer: {
    gap: 12,
    marginTop: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  error: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  retry: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.accent,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  prompt: {
    flex: 1,
    paddingHorizontal: 18,
    justifyContent: 'center',
    gap: 12,
  },
  promptTitle: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  promptBody: {
    fontSize: 15,
    lineHeight: 22,
    color: HUD.muted,
  },
  promptActions: {
    marginTop: 12,
    gap: 10,
  },
  promptPrimary: {
    height: 54,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptPrimaryText: {
    fontSize: 17,
    fontWeight: '700',
    color: HUD.ink,
  },
  promptSecondary: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptSecondaryText: {
    fontSize: 17,
    fontWeight: '600',
    color: HUD.text,
  },
  ftpHero: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  ftpValue: {
    fontSize: 64,
    fontWeight: '700',
    letterSpacing: -1.5,
    color: HUD.accent,
    fontVariant: ['tabular-nums'],
  },
  ftpUnit: {
    marginBottom: 12,
    fontSize: 22,
    fontWeight: '600',
    color: HUD.muted,
  },
});
