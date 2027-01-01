package in.kaamsetu.api.booking;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateBookingRequest(
        @NotBlank String listingId,
        @NotBlank @Size(max = 80) String applicantId,
        @NotBlank @Size(max = 100) String applicantName,
        @Size(max = 20) String applicantPhone,
        @Min(1) @Max(500) int peopleCount
) {
}
