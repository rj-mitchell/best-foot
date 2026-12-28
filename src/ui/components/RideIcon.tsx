import type { ServiceSummary } from '../../engine/transit';
import { RIDE_NAME, rideKind, rideSvg, type RideKind } from '../transport';

/** The symbol for a kind of public transport, in the colour and size of the text around it. */
export function RideIcon({ kind }: { kind: RideKind }) {
  return <span class="ride-icon" role="img" aria-label={RIDE_NAME[kind]} dangerouslySetInnerHTML={{ __html: rideSvg(kind) }} />;
}

/** What a service is ridden on, in order: a bus, or a bus and then a train. */
export function kindsOf(s: ServiceSummary): RideKind[] {
  const rides = s.journeys[0]?.rides ?? [];
  return rides.length ? rides.map((r) => rideKind(r.mode)) : ['bus'];
}
