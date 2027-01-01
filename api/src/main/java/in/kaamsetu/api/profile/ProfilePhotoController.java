package in.kaamsetu.api.profile;

import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/v1/profile-photos")
public class ProfilePhotoController {
    private final ProfilePhotoStorage photos;

    public ProfilePhotoController(ProfilePhotoStorage photos) {
        this.photos = photos;
    }

    @PutMapping(value = "/{ownerId}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, String> upload(@PathVariable String ownerId, @RequestPart("photo") MultipartFile photo)
            throws IOException {
        return Map.of("photoUrl", photos.save(ownerId, photo));
    }

    @DeleteMapping("/{ownerId}")
    public ResponseEntity<Void> delete(@PathVariable String ownerId) throws IOException {
        photos.delete(ownerId);
        return ResponseEntity.noContent().build();
    }

    @org.springframework.web.bind.annotation.GetMapping(value = "/{ownerId}", produces = MediaType.IMAGE_JPEG_VALUE)
    public ResponseEntity<FileSystemResource> get(@PathVariable String ownerId) {
        var path = photos.find(ownerId);
        if (path == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_JPEG)
                .header(HttpHeaders.CACHE_CONTROL, CacheControl.maxAge(1, TimeUnit.HOURS).cachePublic().getHeaderValue())
                .body(new FileSystemResource(path));
    }
}
