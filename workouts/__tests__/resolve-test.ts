import { isCatalogId, resolveWorkout } from "@/workouts/resolve";

const mockGetUserWorkout = jest.fn();

jest.mock("@/services/workouts", () => ({
  getUserWorkout: (id: string) => mockGetUserWorkout(id),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe("isCatalogId", () => {
  it("recognises a catalog id", () => {
    expect(isCatalogId("catalog:antelope")).toBe(true);
  });

  it("rejects a rider workout id", () => {
    expect(isCatalogId("m5k2j9abc")).toBe(false);
  });
});

describe("resolveWorkout", () => {
  it("reads a catalog id from the bundled catalog without touching Firestore", async () => {
    const workout = await resolveWorkout("catalog:antelope");
    expect(workout?.name).toBe("Antelope");
    expect(mockGetUserWorkout).not.toHaveBeenCalled();
  });

  it("returns null for an unknown catalog slug", async () => {
    expect(await resolveWorkout("catalog:nope")).toBeNull();
  });

  it("reads any other id from Firestore", async () => {
    mockGetUserWorkout.mockResolvedValue({ id: "w1", name: "Mine" });
    expect(await resolveWorkout("w1")).toMatchObject({ name: "Mine" });
    expect(mockGetUserWorkout).toHaveBeenCalledWith("w1");
  });

  it("returns null when Firestore has no such workout", async () => {
    mockGetUserWorkout.mockResolvedValue(null);
    expect(await resolveWorkout("gone")).toBeNull();
  });

  it("resolves the FTP ramp by its own unprefixed id without touching Firestore", async () => {
    const ramp = await resolveWorkout("ftp-ramp");
    expect(ramp?.mode).toBe("ftpRamp");
    expect(mockGetUserWorkout).not.toHaveBeenCalled();
  });
});
