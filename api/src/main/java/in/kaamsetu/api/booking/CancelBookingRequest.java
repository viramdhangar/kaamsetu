package in.kaamsetu.api.booking;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CancelBookingRequest(
        @NotBlank @Size(max = 80) String actorId,
        @NotBlank @Size(max = 240) String reason
) {
}
