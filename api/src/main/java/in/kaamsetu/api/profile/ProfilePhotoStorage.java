package in.kaamsetu.api.profile;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Iterator;

@Component
public class ProfilePhotoStorage {
    private static final long MAX_UPLOAD_BYTES = 5L * 1024 * 1024;
    private static final int MAX_SOURCE_DIMENSION = 4096;
    private static final int OUTPUT_SIZE = 512;

    private final Path directory;

    public ProfilePhotoStorage(@Value("${kaamsetu.profile-photo-dir:./data/profile-photos}") String directory) {
        this.directory = Path.of(directory).toAbsolutePath().normalize();
    }

    public String save(String ownerId, MultipartFile photo) throws IOException {
        if (ownerId == null || ownerId.isBlank() || ownerId.length() > 80) {
            throw new IllegalArgumentException("A valid profile is required for this photo.");
        }
        if (photo == null || photo.isEmpty() || photo.getSize() > MAX_UPLOAD_BYTES) {
            throw new IllegalArgumentException("Choose an image smaller than 5 MB.");
        }
        if (!"image/jpeg".equalsIgnoreCase(photo.getContentType())
                && !"image/png".equalsIgnoreCase(photo.getContentType())) {
            throw new IllegalArgumentException("Choose a JPG or PNG image.");
        }

        BufferedImage source = readBoundedImage(photo.getInputStream());
        double scale = Math.min(1d, (double) OUTPUT_SIZE / Math.max(source.getWidth(), source.getHeight()));
        int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
        BufferedImage resized = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = resized.createGraphics();
        try {
            graphics.setColor(java.awt.Color.WHITE);
            graphics.fillRect(0, 0, width, height);
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            graphics.drawImage(source, 0, 0, width, height, null);
        } finally {
            graphics.dispose();
            source.flush();
        }

        Files.createDirectories(directory);
        if (!ImageIO.write(resized, "jpg", fileFor(ownerId).toFile())) {
            throw new IOException("Could not save the profile image.");
        }
        resized.flush();
        return photoUrl(ownerId);
    }

    public boolean delete(String ownerId) throws IOException {
        return Files.deleteIfExists(fileFor(ownerId));
    }

    public Path find(String ownerId) {
        Path path = fileFor(ownerId);
        return Files.isRegularFile(path) ? path : null;
    }

    public String photoUrl(String ownerId) {
        String path = "/api/v1/profile-photos/" + ownerId;
        try {
            return path + "?v=" + Files.getLastModifiedTime(fileFor(ownerId)).toMillis();
        } catch (IOException ignored) {
            return path;
        }
    }

    public String photoUrlIfPresent(String ownerId) {
        return find(ownerId) == null ? null : photoUrl(ownerId);
    }

    private Path fileFor(String ownerId) {
        if (ownerId == null || ownerId.isBlank() || ownerId.length() > 80) {
            throw new IllegalArgumentException("A valid profile is required.");
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(ownerId.getBytes(StandardCharsets.UTF_8));
            return directory.resolve(HexFormat.of().formatHex(digest) + ".jpg");
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable.", impossible);
        }
    }

    private static BufferedImage readBoundedImage(InputStream input) throws IOException {
        try (ImageInputStream imageInput = ImageIO.createImageInputStream(input)) {
            if (imageInput == null) throw new IllegalArgumentException("The selected file is not a supported image.");
            Iterator<ImageReader> readers = ImageIO.getImageReaders(imageInput);
            if (!readers.hasNext()) throw new IllegalArgumentException("Choose a valid JPG or PNG image.");
            ImageReader reader = readers.next();
            try {
                reader.setInput(imageInput, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > MAX_SOURCE_DIMENSION || height > MAX_SOURCE_DIMENSION
                        || (long) width * height > 16_000_000L) {
                    throw new IllegalArgumentException("Choose an image no larger than 4096 × 4096 pixels.");
                }
                BufferedImage decoded = reader.read(0);
                if (decoded == null) throw new IllegalArgumentException("Choose a valid JPG or PNG image.");
                return decoded;
            } finally {
                reader.dispose();
            }
        }
    }
}
