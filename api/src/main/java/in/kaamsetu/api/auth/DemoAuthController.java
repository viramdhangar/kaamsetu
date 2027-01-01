package in.kaamsetu.api.auth;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
@ConditionalOnProperty(name = "app.demo-mode", havingValue = "true", matchIfMissing = true)
public class DemoAuthController {
    @GetMapping("/demo")
    public DemoSession demoSession() {
        // OTP delivery and verification will be enabled after the SMS provider is selected.
        return new DemoSession("dev-demo-user", "रामलाल", "मंदसौर", "", "DEVELOPMENT_ONLY");
    }

    public record DemoSession(String userId, String displayName, String village, String phone, String mode) {
    }
}
