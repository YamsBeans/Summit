import { imageKind } from "@/utils/uploadBody";

describe("imageKind", () => {
  it("reads the extension of a native file path", () => {
    expect(imageKind("file:///data/user/0/cache/ImagePicker/abc.png")).toEqual({ ext: "png", mimeType: "image/png" });
    expect(imageKind("file:///tmp/IMG_1.JPEG?x=1")).toEqual({ ext: "jpg", mimeType: "image/jpeg" });
  });

  it("uses the data: header on web instead of splitting the base64 on dots", () => {
    const uri = "data:image/png;base64,iVBORw0KGgo.AAAA/BBBB";
    expect(imageKind(uri)).toEqual({ ext: "png", mimeType: "image/png" });
  });

  it("prefers a blob's MIME type for blob: URIs", () => {
    expect(imageKind("blob:http://localhost:8081/1234-5678", "image/webp")).toEqual({ ext: "webp", mimeType: "image/webp" });
    expect(imageKind("blob:http://localhost:8081/1234-5678", "")).toEqual({ ext: "jpg", mimeType: "image/jpeg" });
  });

  it("falls back to JPEG for unknown or missing extensions", () => {
    expect(imageKind("content://media/external/images/1234")).toEqual({ ext: "jpg", mimeType: "image/jpeg" });
    expect(imageKind("file:///x/photo.heic")).toEqual({ ext: "jpg", mimeType: "image/jpeg" });
  });
});
