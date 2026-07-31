import {
  deleteUserCourse,
  getUserCourse,
  listUserCourses,
  saveUserCourse,
} from "@/services/courses";
import type { Course } from "@/utilities/types";

const mockSet = jest.fn((_data: unknown, _options?: unknown) =>
  Promise.resolve(),
);
const mockDelete = jest.fn(() => Promise.resolve());
const mockDocGet = jest.fn();
const mockCollectionGet = jest.fn();
const mockDoc = jest.fn();

jest.mock("@react-native-firebase/auth", () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: "test-uid" } })),
}));

jest.mock("@react-native-firebase/firestore", () => {
  const courseDoc = (id: string) => ({
    id,
    set: mockSet,
    delete: mockDelete,
    get: mockDocGet,
  });
  const coursesCollection = {
    // Wrapped rather than assigned: jest.mock factories are hoisted above the
    // const declarations, so a direct reference would read a binding still in
    // its temporal dead zone. Same reason as in workouts.test.ts.
    doc: (...args: unknown[]) => {
      mockDoc(...args);
      return courseDoc((args[0] as string) ?? "generated-id");
    },
    get: (...args: unknown[]) => mockCollectionGet(...args),
  };
  const userDoc = { collection: jest.fn(() => coursesCollection) };
  const usersCollection = { doc: jest.fn(() => userDoc) };
  const firestore: any = jest.fn(() => ({
    collection: jest.fn(() => usersCollection),
  }));
  firestore.FieldValue = { serverTimestamp: jest.fn(() => "SERVER_TIMESTAMP") };
  return { __esModule: true, default: firestore };
});

const course = (overrides: Partial<Course> = {}): Course => ({
  id: "c1",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling",
  source: "user",
  segments: [{ id: "s0", name: "Climb 1", distanceM: 800, gradePct: 6.2 }],
  ...overrides,
});

beforeEach(() => {
  mockSet.mockClear();
  mockDelete.mockClear();
  mockDocGet.mockReset();
  mockCollectionGet.mockReset();
  mockDoc.mockClear();
});

describe("listUserCourses", () => {
  it("stamps the id and marks every course as the rider's own", async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [
        {
          id: "abc",
          data: () => ({
            name: "Sunday Loop",
            description: "",
            archetype: "rolling",
            segments: [],
          }),
        },
      ],
    });

    const courses = await listUserCourses();

    expect(courses).toHaveLength(1);
    expect(courses[0].id).toBe("abc");
    expect(courses[0].source).toBe("user");
  });

  it("overrides a stored source rather than trusting it", async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [
        {
          id: "abc",
          data: () => ({
            name: "Sunday Loop",
            description: "",
            archetype: "rolling",
            segments: [],
            source: "catalog",
          }),
        },
      ],
    });

    const courses = await listUserCourses();

    expect(courses[0].source).toBe("user");
  });
});

describe("getUserCourse", () => {
  it("returns null when the course is gone", async () => {
    mockDocGet.mockResolvedValue({ exists: () => false });

    expect(await getUserCourse("abc")).toBeNull();
  });

  it("returns the course when it exists", async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      data: () => ({ name: "Sunday Loop", segments: [] }),
    });

    const found = await getUserCourse("abc");

    expect(found?.name).toBe("Sunday Loop");
    expect(found?.id).toBe("abc");
  });

  it("overrides a stored source rather than trusting it", async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      data: () => ({ name: "Sunday Loop", segments: [], source: "catalog" }),
    });

    expect((await getUserCourse("abc"))?.source).toBe("user");
  });
});

describe("saveUserCourse", () => {
  it("writes the course fields and a server timestamp", async () => {
    await saveUserCourse(course());

    const payload = mockSet.mock.calls[0][0] as Record<string, unknown>;

    expect(payload).toMatchObject({
      name: "Sunday Loop",
      archetype: "rolling",
      source: "user",
      updatedAt: "SERVER_TIMESTAMP",
    });
    expect(mockSet.mock.calls[0][1]).toEqual({ merge: true });
  });

  it("omits laps rather than writing undefined", async () => {
    await saveUserCourse(course());

    const payload = mockSet.mock.calls[0][0] as Record<string, unknown>;

    expect("laps" in payload).toBe(false);
  });

  it("writes laps when the course has them", async () => {
    await saveUserCourse(course({ laps: 8 }));

    expect(mockSet.mock.calls[0][0]).toMatchObject({ laps: 8 });
  });

  it("asks Firestore for a fresh id when the course has none", async () => {
    const id = await saveUserCourse(course({ id: "" }));

    expect(mockDoc).toHaveBeenCalledWith();
    expect(id).toBe("generated-id");
  });

  it("keeps the existing id when the course has one", async () => {
    const id = await saveUserCourse(course({ id: "c1" }));

    expect(mockDoc).toHaveBeenCalledWith("c1");
    expect(id).toBe("c1");
  });
});

describe("deleteUserCourse", () => {
  it("deletes the document", async () => {
    await deleteUserCourse("abc");

    expect(mockDoc).toHaveBeenCalledWith("abc");
    expect(mockDelete).toHaveBeenCalled();
  });
});
