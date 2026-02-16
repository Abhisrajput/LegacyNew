import { ValidationResult, BddTestResult } from '@/types/project';

export const MOCK_CLONE_LOGS = [
  'Cloning into project directory...',
  'remote: Enumerating objects: 1,247, done.',
  'remote: Counting objects: 100% (1247/1247), done.',
  'remote: Compressing objects: 100% (892/892), done.',
  'Receiving objects: 100% (1247/1247), 4.82 MiB | 12.3 MiB/s, done.',
  'Resolving deltas: 100% (634/634), done.',
  'Checking out files: 100% (187/187), done.',
  'Codebase acquired successfully.',
];

export const MOCK_FILE_TREE = [
  { name: 'src/', type: 'dir', children: [
    { name: 'controllers/', type: 'dir', children: [
      { name: 'UserController.java', type: 'file' },
      { name: 'OrderController.java', type: 'file' },
      { name: 'PaymentController.java', type: 'file' },
    ]},
    { name: 'services/', type: 'dir', children: [
      { name: 'UserService.java', type: 'file' },
      { name: 'OrderService.java', type: 'file' },
      { name: 'PaymentService.java', type: 'file' },
      { name: 'NotificationService.java', type: 'file' },
    ]},
    { name: 'models/', type: 'dir', children: [
      { name: 'User.java', type: 'file' },
      { name: 'Order.java', type: 'file' },
      { name: 'Payment.java', type: 'file' },
    ]},
    { name: 'config/', type: 'dir', children: [
      { name: 'DatabaseConfig.java', type: 'file' },
      { name: 'SecurityConfig.java', type: 'file' },
    ]},
  ]},
  { name: 'pom.xml', type: 'file' },
  { name: 'README.md', type: 'file' },
];

export const MOCK_REQUIREMENTS_TEXT = `# System Requirements — Legacy Order Management System

## 1. User Management
### 1.1 User Registration
The system SHALL allow new users to register with email, password, and profile information.
The system SHALL validate email uniqueness during registration.
The system SHALL enforce password complexity requirements (min 8 chars, 1 uppercase, 1 number).

### 1.2 User Authentication
The system SHALL authenticate users via email/password credentials.
The system SHALL support session-based authentication with configurable timeout.
The system SHALL lock accounts after 5 consecutive failed login attempts.

## 2. Order Processing
### 2.1 Order Creation
The system SHALL allow authenticated users to create new orders.
The system SHALL validate product availability before order confirmation.
The system SHALL calculate order totals including tax and shipping.

### 2.2 Order Status Management
The system SHALL track orders through states: PENDING → CONFIRMED → SHIPPED → DELIVERED.
The system SHALL send email notifications on status transitions.
The system SHALL allow order cancellation only in PENDING state.

## 3. Payment Processing
### 3.1 Payment Methods
The system SHALL support credit card and bank transfer payment methods.
The system SHALL integrate with external payment gateway for card processing.
The system SHALL store payment records with transaction references.

### 3.2 Refund Processing
The system SHALL allow refunds for orders in CONFIRMED or DELIVERED state.
The system SHALL process refunds through the original payment method.

## 4. Notification System
### 4.1 Email Notifications
The system SHALL send order confirmation emails.
The system SHALL send shipping notification emails with tracking information.
The system SHALL send password reset emails with time-limited tokens.`;

export const MOCK_VALIDATION: ValidationResult = {
  confidenceScore: 87,
  findings: [
    { id: 'f1', category: 'Missing Requirements', severity: 'warning', message: 'No requirements found for audit logging functionality detected in SecurityConfig.java', codeLocation: 'src/config/SecurityConfig.java', lineNumber: 45 },
    { id: 'f2', category: 'Missing Requirements', severity: 'critical', message: 'Rate limiting middleware detected but not documented in requirements', codeLocation: 'src/config/SecurityConfig.java', lineNumber: 78 },
    { id: 'f3', category: 'Inconsistency', severity: 'warning', message: 'Order states in code include PROCESSING which is not in requirements', codeLocation: 'src/models/Order.java', lineNumber: 12 },
    { id: 'f4', category: 'Coverage', severity: 'info', message: 'NotificationService includes SMS capability not covered in requirements', codeLocation: 'src/services/NotificationService.java', lineNumber: 34 },
    { id: 'f5', category: 'Coverage', severity: 'info', message: 'Database migration scripts detected — consider documenting schema requirements', codeLocation: 'db/migrations/', lineNumber: 1 },
  ],
  timestamp: new Date().toISOString(),
};

export const MOCK_BDD_FILES = [
  { name: 'user_registration.feature', content: `Feature: User Registration
  Scenario: Successful registration
    Given a new user with valid credentials
    When they submit the registration form
    Then the account should be created
    And a confirmation email should be sent

  Scenario: Duplicate email registration
    Given a user with email "test@example.com" exists
    When a new user tries to register with "test@example.com"
    Then registration should fail with "Email already exists"` },
  { name: 'order_processing.feature', content: `Feature: Order Processing
  Scenario: Create a new order
    Given an authenticated user
    And products are available in inventory
    When the user creates a new order
    Then the order should be in PENDING state
    And the order total should include tax

  Scenario: Cancel a pending order
    Given an order in PENDING state
    When the user cancels the order
    Then the order status should be CANCELLED
    And the inventory should be restored` },
  { name: 'payment_processing.feature', content: `Feature: Payment Processing
  Scenario: Successful credit card payment
    Given an order in PENDING state
    When the user pays with a valid credit card
    Then payment should be processed
    And the order should move to CONFIRMED state

  Scenario: Process refund
    Given a DELIVERED order with completed payment
    When the user requests a refund
    Then the refund should be processed
    And the user should be notified` },
];

export const MOCK_BDD_RESULTS: BddTestResult[] = [
  { name: 'User Registration > Successful registration', status: 'pass', duration: 234 },
  { name: 'User Registration > Duplicate email registration', status: 'pass', duration: 189 },
  { name: 'Order Processing > Create a new order', status: 'pass', duration: 312 },
  { name: 'Order Processing > Cancel a pending order', status: 'pass', duration: 267 },
  { name: 'Payment Processing > Successful credit card payment', status: 'pass', duration: 445 },
  { name: 'Payment Processing > Process refund', status: 'fail', duration: 523, error: 'Expected refund status PROCESSED but got PENDING_REVIEW. The legacy system routes refunds through manual approval.' },
];

export const MOCK_CAPABILITY_MAP = [
  {
    capability: 'Customer Management',
    components: [
      { name: 'UserController', path: 'src/controllers/UserController.java', coverage: 'full' },
      { name: 'UserService', path: 'src/services/UserService.java', coverage: 'full' },
      { name: 'User', path: 'src/models/User.java', coverage: 'full' },
    ],
  },
  {
    capability: 'Order Fulfillment',
    components: [
      { name: 'OrderController', path: 'src/controllers/OrderController.java', coverage: 'full' },
      { name: 'OrderService', path: 'src/services/OrderService.java', coverage: 'full' },
      { name: 'Order', path: 'src/models/Order.java', coverage: 'full' },
    ],
  },
  {
    capability: 'Payment Processing',
    components: [
      { name: 'PaymentController', path: 'src/controllers/PaymentController.java', coverage: 'full' },
      { name: 'PaymentService', path: 'src/services/PaymentService.java', coverage: 'partial' },
      { name: 'Payment', path: 'src/models/Payment.java', coverage: 'full' },
    ],
  },
  {
    capability: 'Notifications',
    components: [
      { name: 'NotificationService', path: 'src/services/NotificationService.java', coverage: 'partial' },
    ],
  },
  {
    capability: 'Security & Access Control',
    components: [
      { name: 'SecurityConfig', path: 'src/config/SecurityConfig.java', coverage: 'full' },
    ],
  },
];

export const MOCK_APPROACH_DOC = `# Modernization Approach Document

## Executive Summary
The legacy Order Management System will be modernized using a microservices architecture deployed on containerized infrastructure. The approach prioritizes behavioral equivalence while introducing modern patterns for scalability and maintainability.

## Target Architecture
- **Frontend**: React + TypeScript SPA
- **API Gateway**: Kong / AWS API Gateway
- **Services**: Node.js microservices (User, Order, Payment, Notification)
- **Database**: PostgreSQL (primary), Redis (caching)
- **Messaging**: RabbitMQ for async communication
- **Deployment**: Docker + Kubernetes on AWS EKS

## Migration Strategy
1. **Strangler Fig Pattern**: Gradually replace legacy endpoints
2. **Database-per-service**: Each microservice owns its data
3. **Event-driven**: Async events replace synchronous inter-service calls
4. **Feature flags**: Gradual rollout with instant rollback capability

## Risk Assessment
| Risk | Impact | Mitigation |
|------|--------|------------|
| Data migration errors | High | Dual-write period with reconciliation |
| Service integration failures | Medium | Contract testing + circuit breakers |
| Performance regression | Medium | Load testing before cutover |
| Knowledge gap | Low | Documentation + pair programming |`;

export const MOCK_ARCHITECTURE_MERMAID = `graph TD
    Client[React SPA] --> Gateway[API Gateway]
    Gateway --> UserSvc[User Service]
    Gateway --> OrderSvc[Order Service]
    Gateway --> PaymentSvc[Payment Service]
    
    UserSvc --> UserDB[(User DB)]
    OrderSvc --> OrderDB[(Order DB)]
    PaymentSvc --> PaymentDB[(Payment DB)]
    
    OrderSvc --> MQ[RabbitMQ]
    MQ --> NotifSvc[Notification Service]
    PaymentSvc --> ExtPay[Payment Gateway]
    
    NotifSvc --> Email[Email Provider]
    
    style Client fill:#4f9cf7,color:#fff
    style Gateway fill:#f5a623,color:#fff
    style UserSvc fill:#7ed321,color:#fff
    style OrderSvc fill:#7ed321,color:#fff
    style PaymentSvc fill:#7ed321,color:#fff
    style NotifSvc fill:#7ed321,color:#fff`;

export const MOCK_INFRA_MERMAID = `graph TB
    subgraph AWS Cloud
        subgraph EKS Cluster
            subgraph Namespace: Production
                US[User Service Pod x3]
                OS[Order Service Pod x3]
                PS[Payment Service Pod x2]
                NS[Notification Service Pod x2]
            end
        end
        
        ALB[Application Load Balancer]
        RDS[(RDS PostgreSQL)]
        EC[(ElastiCache Redis)]
        MQ[Amazon MQ]
        S3[S3 Bucket]
    end
    
    ALB --> US
    ALB --> OS
    ALB --> PS
    US --> RDS
    OS --> RDS
    PS --> RDS
    OS --> EC
    OS --> MQ
    MQ --> NS
    NS --> S3`;

export const MOCK_DEPLOY_MERMAID = `graph LR
    subgraph CI/CD Pipeline
        GH[GitHub] --> GA[GitHub Actions]
        GA --> Build[Build & Test]
        Build --> Push[Push to ECR]
        Push --> Deploy[Deploy to EKS]
    end
    
    subgraph Environments
        Deploy --> Dev[Dev Cluster]
        Deploy --> Staging[Staging Cluster]
        Deploy --> Prod[Production Cluster]
    end
    
    subgraph Monitoring
        Prod --> CW[CloudWatch]
        Prod --> DD[Datadog]
        Prod --> PD[PagerDuty]
    end`;

export const MOCK_GENERATED_CODE_TREE = [
  { name: 'services/', type: 'dir', children: [
    { name: 'user-service/', type: 'dir', children: [
      { name: 'src/', type: 'dir', children: [
        { name: 'index.ts', type: 'file', content: 'import express from "express";\nconst app = express();\n// User service entry point' },
        { name: 'routes.ts', type: 'file', content: 'import { Router } from "express";\nexport const router = Router();\n// User routes' },
        { name: 'user.model.ts', type: 'file', content: 'export interface User {\n  id: string;\n  email: string;\n  name: string;\n}' },
      ]},
      { name: 'package.json', type: 'file' },
      { name: 'Dockerfile', type: 'file' },
    ]},
    { name: 'order-service/', type: 'dir', children: [
      { name: 'src/', type: 'dir', children: [
        { name: 'index.ts', type: 'file' },
        { name: 'routes.ts', type: 'file' },
        { name: 'order.model.ts', type: 'file' },
      ]},
      { name: 'package.json', type: 'file' },
      { name: 'Dockerfile', type: 'file' },
    ]},
    { name: 'payment-service/', type: 'dir', children: [
      { name: 'src/', type: 'dir', children: [
        { name: 'index.ts', type: 'file' },
        { name: 'routes.ts', type: 'file' },
      ]},
      { name: 'package.json', type: 'file' },
    ]},
  ]},
  { name: 'infrastructure/', type: 'dir', children: [
    { name: 'k8s/', type: 'dir', children: [
      { name: 'deployment.yaml', type: 'file' },
      { name: 'service.yaml', type: 'file' },
      { name: 'ingress.yaml', type: 'file' },
    ]},
    { name: 'terraform/', type: 'dir', children: [
      { name: 'main.tf', type: 'file' },
      { name: 'variables.tf', type: 'file' },
    ]},
  ]},
  { name: 'docker-compose.yml', type: 'file' },
];

export const MOCK_TRACEABILITY = [
  { requirement: 'User Registration', component: 'user-service/src/routes.ts', status: 'implemented' as const },
  { requirement: 'User Authentication', component: 'user-service/src/auth.middleware.ts', status: 'implemented' as const },
  { requirement: 'Order Creation', component: 'order-service/src/routes.ts', status: 'implemented' as const },
  { requirement: 'Order Status Management', component: 'order-service/src/order.model.ts', status: 'implemented' as const },
  { requirement: 'Payment Methods', component: 'payment-service/src/routes.ts', status: 'implemented' as const },
  { requirement: 'Refund Processing', component: 'payment-service/src/refund.ts', status: 'partial' as const },
  { requirement: 'Email Notifications', component: 'notification-service/src/email.ts', status: 'implemented' as const },
  { requirement: 'Audit Logging', component: '—', status: 'missing' as const },
];

export const MOCK_PARALLEL_LEGACY_RESULTS: BddTestResult[] = [
  { name: 'User Registration > Successful registration', status: 'pass', duration: 234 },
  { name: 'User Registration > Duplicate email', status: 'pass', duration: 189 },
  { name: 'Order Processing > Create order', status: 'pass', duration: 312 },
  { name: 'Order Processing > Cancel order', status: 'pass', duration: 267 },
  { name: 'Payment > Credit card', status: 'pass', duration: 445 },
  { name: 'Payment > Refund', status: 'fail', duration: 523 },
];

export const MOCK_PARALLEL_MODERN_RESULTS: BddTestResult[] = [
  { name: 'User Registration > Successful registration', status: 'pass', duration: 112 },
  { name: 'User Registration > Duplicate email', status: 'pass', duration: 98 },
  { name: 'Order Processing > Create order', status: 'pass', duration: 156 },
  { name: 'Order Processing > Cancel order', status: 'pass', duration: 134 },
  { name: 'Payment > Credit card', status: 'pass', duration: 201 },
  { name: 'Payment > Refund', status: 'pass', duration: 189 },
];
