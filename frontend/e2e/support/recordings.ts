/** Recordings made up for tests. */

/**
 * A made-up GPX run like a watch app exports: a point a second heading north at 3 m/s, with
 * heart rate and (one foot's) cadence in Garmin's extension.
 */
export function gpxRun(start: Date, seconds = 1200): string {
  const points: string[] = [];
  for (let i = 0; i <= seconds; i += 1) {
    const time = new Date(start.getTime() + i * 1000).toISOString().replace(".000Z", "Z");
    const lat = (-44.27 + (i * 3) / 111_195).toFixed(7);
    points.push(
      `<trkpt lat="${lat}" lon="171.2400000"><ele>${(50 + i / 100).toFixed(1)}</ele>` +
        `<time>${time}</time><extensions><gpxtpx:TrackPointExtension>` +
        `<gpxtpx:hr>${140 + (i % 10)}</gpxtpx:hr><gpxtpx:cad>85</gpxtpx:cad>` +
        "</gpxtpx:TrackPointExtension></extensions></trkpt>",
    );
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1" ' +
    'xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">' +
    `<trk><name>Harbour loop</name><type>running</type><trkseg>${points.join("")}</trkseg>` +
    "</trk></gpx>"
  );
}

/** Two days ago at the top of an hour, so the run is well in the past wherever it's read. */
export function twoDaysAgo(): Date {
  const start = new Date(Date.now() - 2 * 86_400_000);
  start.setUTCMinutes(0, 0, 0);
  return start;
}
