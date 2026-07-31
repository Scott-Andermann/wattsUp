import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockGetDocumentAsync = jest.fn();
const mockText = jest.fn();
const mockSaveUserCourse = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack, push: jest.fn() }),
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));

jest.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    text() {
      return mockText();
    }
  },
}));

jest.mock("@/services/courses", () => ({
  saveUserCourse: (...args: unknown[]) => mockSaveUserCourse(...args),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseImportScreen from "@/app/course/import";

const DEG_PER_M = 1 / 111194.9;

/** 2 km climbing 100 m, named by the track. */
const validGpx = `<?xml version="1.0"?>
<gpx version="1.1"><trk><name>Col de Test</name><trkseg>${Array.from(
  { length: 21 },
  (_, i) =>
    `<trkpt lat="${45 + i * 100 * DEG_PER_M}" lon="7.0"><ele>${i * 5}</ele></trkpt>`,
).join("")}</trkseg></trk></gpx>`;

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseImportScreen />
    </QueryClientProvider>,
  );
}

const pickReturns = (gpx: string) => {
  mockGetDocumentAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///tmp/col.gpx", name: "col.gpx" }],
  });
  mockText.mockResolvedValue(gpx);
};

beforeEach(() => {
  mockReplace.mockClear();
  mockBack.mockClear();
  mockGetDocumentAsync.mockReset();
  mockText.mockReset();
  mockSaveUserCourse.mockReset();
});

describe("CourseImportScreen", () => {
  it("previews a parsed course with its profile and stats", async () => {
    pickReturns(validGpx);
    const view = await renderScreen();

    await fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() =>
      expect(view.getByTestId("course-profile-chart")).toBeTruthy(),
    );
    expect(view.getByDisplayValue("Col de Test")).toBeTruthy();
    expect(view.getByText(/2\.0 km/)).toBeTruthy();
  });

  it("shows the parse error and does not save", async () => {
    pickReturns("not a gpx at all");
    const view = await renderScreen();

    await fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() =>
      expect(view.getByText("This file has no track data.")).toBeTruthy(),
    );
    expect(view.queryByLabelText("Save course")).toBeNull();
    expect(mockSaveUserCourse).not.toHaveBeenCalled();
  });

  it("does nothing when the rider cancels the picker", async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: true });
    const view = await renderScreen();

    await fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() => expect(mockGetDocumentAsync).toHaveBeenCalled());
    expect(view.queryByTestId("course-profile-chart")).toBeNull();
  });

  it("saves the course under the edited name and opens it", async () => {
    pickReturns(validGpx);
    mockSaveUserCourse.mockResolvedValue("new-id");
    const view = await renderScreen();

    await fireEvent.press(view.getByLabelText("Choose a GPX file"));
    await waitFor(() =>
      expect(view.getByDisplayValue("Col de Test")).toBeTruthy(),
    );

    await fireEvent.changeText(view.getByLabelText("Course name"), "My Climb");
    await fireEvent.press(view.getByLabelText("Save course"));

    await waitFor(() => expect(mockSaveUserCourse).toHaveBeenCalled());
    expect(mockSaveUserCourse.mock.calls[0][0]).toMatchObject({
      name: "My Climb",
      source: "user",
    });
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/course/[id]",
      params: { id: "new-id" },
    });
  });

  it("reports a failed save without losing the parsed course", async () => {
    pickReturns(validGpx);
    mockSaveUserCourse.mockRejectedValue(new Error("offline"));
    const view = await renderScreen();

    await fireEvent.press(view.getByLabelText("Choose a GPX file"));
    await waitFor(() =>
      expect(view.getByDisplayValue("Col de Test")).toBeTruthy(),
    );

    await fireEvent.press(view.getByLabelText("Save course"));

    await waitFor(() =>
      expect(view.getByText("Could not save this course.")).toBeTruthy(),
    );
    expect(view.getByLabelText("Save course")).toBeTruthy();
  });
});
