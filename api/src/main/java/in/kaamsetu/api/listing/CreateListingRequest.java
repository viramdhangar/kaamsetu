package in.kaamsetu.api.listing;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

public record CreateListingRequest(
        @NotBlank @Size(max = 80) String ownerId,
        @NotBlank @Size(max = 100) String ownerName,
        @Size(max = 20) String ownerPhone,
        @NotBlank @Size(max = 500) String workDescription,
        @NotBlank @Size(max = 120) String village,
        Double latitude,
        Double longitude,
        @NotNull LocalDate startDate,
        @NotNull LocalDate endDate,
        @Min(1) @Max(500) int peopleCount,
        @Min(0) @Max(100000) int dailyWage
) {
}
