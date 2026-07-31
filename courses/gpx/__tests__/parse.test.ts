import { GpxParseError, parseGpx } from "@/courses/gpx/parse";

/** ~222 m between consecutive latitudes, so the fixture clears the 500 m floor. */
const trkpt = (lat: number, ele: number) =>
  `<trkpt lat="${lat}" lon="7.0"><ele>${ele}</ele></trkpt>`;

const gpxWith = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`;

const validGpx = gpxWith(`
  <trk>
    <name>Test Climb</name>
    <desc>A test route</desc>
    <trkseg>
      ${trkpt(45.0, 1000)}
      ${trkpt(45.002, 1010)}
      ${trkpt(45.004, 1030)}
      ${trkpt(45.006, 1035)}
    </trkseg>
  </trk>`);

describe("parseGpx", () => {
  it("reads the track name, description and points", () => {
    const parsed = parseGpx(validGpx);

    expect(parsed.name).toBe("Test Climb");
    expect(parsed.description).toBe("A test route");
    expect(parsed.points).toHaveLength(4);
    expect(parsed.points[0]).toEqual({ lat: 45.0, lon: 7.0, eleM: 1000 });
  });

  it("reads points across multiple track segments", () => {
    const parsed = parseGpx(
      gpxWith(`
        <trk><trkseg>${trkpt(45.0, 1000)}${trkpt(45.002, 1010)}</trkseg>
             <trkseg>${trkpt(45.004, 1030)}${trkpt(45.006, 1035)}</trkseg></trk>`),
    );

    expect(parsed.points).toHaveLength(4);
  });

  it("strips namespace prefixes", () => {
    const namespaced = `<?xml version="1.0"?>
<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1"><gpx:trk><gpx:trkseg>
  <gpx:trkpt lat="45.0" lon="7.0"><gpx:ele>1000</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.002" lon="7.0"><gpx:ele>1010</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.004" lon="7.0"><gpx:ele>1030</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.006" lon="7.0"><gpx:ele>1035</gpx:ele></gpx:trkpt>
</gpx:trkseg></gpx:trk></gpx:gpx>`;

    expect(parseGpx(namespaced).points).toHaveLength(4);
  });

  it("reads attributes in either order", () => {
    const reversed = gpxWith(`
      <trk><trkseg>
        <trkpt lon="7.0" lat="45.0"><ele>1000</ele></trkpt>
        <trkpt lon="7.0" lat="45.002"><ele>1010</ele></trkpt>
        <trkpt lon="7.0" lat="45.004"><ele>1030</ele></trkpt>
        <trkpt lon="7.0" lat="45.006"><ele>1035</ele></trkpt>
      </trkseg></trk>`);

    expect(parseGpx(reversed).points[0].lat).toBe(45.0);
  });

  it("falls back to route points when there is no track", () => {
    const routeOnly = gpxWith(`
      <rte>
        <rtept lat="45.0" lon="7.0"><ele>1000</ele></rtept>
        <rtept lat="45.002" lon="7.0"><ele>1010</ele></rtept>
        <rtept lat="45.004" lon="7.0"><ele>1030</ele></rtept>
        <rtept lat="45.006" lon="7.0"><ele>1035</ele></rtept>
      </rte>`);

    expect(parseGpx(routeOnly).points).toHaveLength(4);
  });

  it("has no name when the track does not name itself", () => {
    const unnamed = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}${trkpt(45.002, 1010)}
        ${trkpt(45.004, 1030)}${trkpt(45.006, 1035)}
      </trkseg></trk>`);

    const parsed = parseGpx(unnamed);

    expect(parsed.name).toBeNull();
    expect(parsed.description).toBe("");
  });

  it("rejects a file with no track data", () => {
    expect(() => parseGpx(gpxWith("<trk><trkseg></trkseg></trk>"))).toThrow(
      new GpxParseError("This file has no track data."),
    );
  });

  it("rejects a single point as no track data", () => {
    expect(() =>
      parseGpx(gpxWith(`<trk><trkseg>${trkpt(45.0, 1000)}</trkseg></trk>`)),
    ).toThrow("This file has no track data.");
  });

  it("rejects something that is not a GPX file at all", () => {
    expect(() => parseGpx("not xml at all")).toThrow(
      "This file has no track data.",
    );
  });

  it("rejects a track with no elevation", () => {
    const flat = gpxWith(`
      <trk><trkseg>
        <trkpt lat="45.0" lon="7.0" />
        <trkpt lat="45.002" lon="7.0" />
        <trkpt lat="45.004" lon="7.0" />
        <trkpt lat="45.006" lon="7.0" />
      </trkseg></trk>`);

    expect(() => parseGpx(flat)).toThrow("This GPX has no elevation data.");
  });

  it("rejects a track where only some points carry elevation", () => {
    const partial = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}
        <trkpt lat="45.002" lon="7.0" />
        ${trkpt(45.004, 1030)}
        ${trkpt(45.006, 1035)}
      </trkseg></trk>`);

    expect(() => parseGpx(partial)).toThrow("This GPX has no elevation data.");
  });

  it("rejects a route shorter than 500 m", () => {
    const short = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}
        ${trkpt(45.0005, 1005)}
      </trkseg></trk>`);

    expect(() => parseGpx(short)).toThrow("This route is too short to ride.");
  });
});
