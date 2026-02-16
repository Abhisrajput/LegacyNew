export interface CodeFile {
  name: string;
  path: string;
  type: 'file' | 'dir';
  language?: string;
  size?: number; // bytes
  lines?: number;
  content?: string;
  children?: CodeFile[];
}

export const MOCK_LEGACY_FILES: CodeFile[] = [
  {
    name: 'src/', type: 'dir', path: 'src/', children: [
      {
        name: 'main/', type: 'dir', path: 'src/main/', children: [
          {
            name: 'OrderService.java', type: 'file', path: 'src/main/OrderService.java', language: 'java', size: 4820, lines: 187,
            content: `package com.legacy.orders;

import java.sql.*;
import java.util.*;

public class OrderService {
    private Connection dbConnection;

    public OrderService() {
        try {
            this.dbConnection = DriverManager.getConnection(
                "jdbc:oracle:thin:@localhost:1521:orcl", "admin", "password123"
            );
        } catch (SQLException e) {
            e.printStackTrace();
        }
    }

    public Order createOrder(String customerId, List<OrderItem> items) {
        String orderId = UUID.randomUUID().toString();
        double total = 0;
        for (OrderItem item : items) {
            total += item.getPrice() * item.getQuantity();
            // Apply discount logic - hardcoded business rules
            if (item.getQuantity() > 10) {
                total -= item.getPrice() * item.getQuantity() * 0.1;
            }
        }
        try {
            PreparedStatement stmt = dbConnection.prepareStatement(
                "INSERT INTO ORDERS (ID, CUSTOMER_ID, TOTAL, STATUS) VALUES (?, ?, ?, ?)"
            );
            stmt.setString(1, orderId);
            stmt.setString(2, customerId);
            stmt.setDouble(3, total);
            stmt.setString(4, "PENDING");
            stmt.executeUpdate();
        } catch (SQLException e) {
            e.printStackTrace();
        }
        return new Order(orderId, customerId, total, "PENDING");
    }

    // ... 140 more lines of tightly coupled CRUD operations
}`
          },
          {
            name: 'CustomerDAO.java', type: 'file', path: 'src/main/CustomerDAO.java', language: 'java', size: 3200, lines: 124,
            content: `package com.legacy.customers;

import java.sql.*;
import java.util.*;

public class CustomerDAO {
    private static CustomerDAO instance;
    private Connection conn;

    private CustomerDAO() {
        try {
            conn = DriverManager.getConnection(
                "jdbc:oracle:thin:@localhost:1521:orcl", "admin", "password123"
            );
        } catch (SQLException e) {
            throw new RuntimeException(e);
        }
    }

    public static synchronized CustomerDAO getInstance() {
        if (instance == null) instance = new CustomerDAO();
        return instance;
    }

    public Customer findById(String id) {
        try {
            PreparedStatement ps = conn.prepareStatement("SELECT * FROM CUSTOMERS WHERE ID = ?");
            ps.setString(1, id);
            ResultSet rs = ps.executeQuery();
            if (rs.next()) {
                return new Customer(
                    rs.getString("ID"),
                    rs.getString("NAME"),
                    rs.getString("EMAIL"),
                    rs.getString("PHONE")
                );
            }
        } catch (SQLException e) {
            e.printStackTrace();
        }
        return null;
    }
}`
          },
          {
            name: 'PaymentProcessor.java', type: 'file', path: 'src/main/PaymentProcessor.java', language: 'java', size: 5100, lines: 210,
            content: `package com.legacy.payments;

import java.sql.*;
import javax.xml.parsers.*;

public class PaymentProcessor {
    // WARNING: DO NOT MODIFY - Last person who changed this was fired
    private Connection conn;
    private static final String GATEWAY_URL = "http://payment-gateway.internal:8080";

    public PaymentResult processPayment(String orderId, double amount, String cardNumber) {
        // Validate card (basic Luhn check)
        if (!isValidCard(cardNumber)) {
            return new PaymentResult(false, "Invalid card");
        }
        // Process via SOAP gateway
        String soapRequest = buildSoapRequest(orderId, amount, cardNumber);
        String response = sendSoapRequest(GATEWAY_URL, soapRequest);
        return parseSoapResponse(response);
    }

    private boolean isValidCard(String number) {
        int sum = 0;
        boolean alternate = false;
        for (int i = number.length() - 1; i >= 0; i--) {
            int n = Character.getNumericValue(number.charAt(i));
            if (alternate) { n *= 2; if (n > 9) n -= 9; }
            sum += n;
            alternate = !alternate;
        }
        return (sum % 10 == 0);
    }
}`
          },
          {
            name: 'ReportGenerator.java', type: 'file', path: 'src/main/ReportGenerator.java', language: 'java', size: 2800, lines: 95,
            content: `package com.legacy.reports;

import java.io.*;
import java.sql.*;

public class ReportGenerator {
    public byte[] generateMonthlyReport(int month, int year) {
        // Direct SQL with string concatenation
        String sql = "SELECT * FROM ORDERS WHERE " +
            "EXTRACT(MONTH FROM ORDER_DATE) = " + month +
            " AND EXTRACT(YEAR FROM ORDER_DATE) = " + year;
        // ... generates PDF report
        return new byte[0]; // placeholder
    }
}`
          },
        ]
      },
      {
        name: 'config/', type: 'dir', path: 'src/config/', children: [
          { name: 'application.properties', type: 'file', path: 'src/config/application.properties', language: 'properties', size: 450, lines: 18, content: `# Legacy Application Config\ndb.url=jdbc:oracle:thin:@localhost:1521:orcl\ndb.user=admin\ndb.password=password123\nserver.port=8080\ngateway.url=http://payment-gateway.internal:8080\nlog.level=DEBUG` },
        ]
      },
    ]
  },
  { name: 'pom.xml', type: 'file', path: 'pom.xml', language: 'xml', size: 1200, lines: 42, content: `<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.legacy</groupId>\n  <artifactId>order-system</artifactId>\n  <version>1.0-SNAPSHOT</version>\n  <dependencies>\n    <dependency>\n      <groupId>com.oracle</groupId>\n      <artifactId>ojdbc8</artifactId>\n    </dependency>\n  </dependencies>\n</project>` },
];

export const MOCK_MODERNIZED_FILES: CodeFile[] = [
  {
    name: 'src/', type: 'dir', path: 'src/', children: [
      {
        name: 'orders/', type: 'dir', path: 'src/orders/', children: [
          {
            name: 'order.service.ts', type: 'file', path: 'src/orders/order.service.ts', language: 'typescript', size: 2100, lines: 72,
            content: `import { Injectable } from '@nestjs/common';\nimport { InjectRepository } from '@nestjs/typeorm';\nimport { Repository } from 'typeorm';\nimport { Order } from './order.entity';\nimport { CreateOrderDto } from './dto/create-order.dto';\nimport { DiscountService } from '../pricing/discount.service';\n\n@Injectable()\nexport class OrderService {\n  constructor(\n    @InjectRepository(Order)\n    private readonly orderRepo: Repository<Order>,\n    private readonly discountService: DiscountService,\n  ) {}\n\n  async create(dto: CreateOrderDto): Promise<Order> {\n    const total = await this.discountService.calculateTotal(dto.items);\n    const order = this.orderRepo.create({\n      customerId: dto.customerId,\n      total,\n      status: 'PENDING',\n    });\n    return this.orderRepo.save(order);\n  }\n\n  async findById(id: string): Promise<Order> {\n    return this.orderRepo.findOneOrFail({ where: { id } });\n  }\n\n  async updateStatus(id: string, status: string): Promise<Order> {\n    await this.orderRepo.update(id, { status });\n    return this.findById(id);\n  }\n\n  async findByCustomer(customerId: string): Promise<Order[]> {\n    return this.orderRepo.find({ where: { customerId }, order: { createdAt: 'DESC' } });\n  }\n}`
          },
          {
            name: 'order.entity.ts', type: 'file', path: 'src/orders/order.entity.ts', language: 'typescript', size: 680, lines: 28,
            content: `import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';\n\n@Entity('orders')\nexport class Order {\n  @PrimaryGeneratedColumn('uuid')\n  id: string;\n\n  @Column()\n  customerId: string;\n\n  @Column('decimal', { precision: 10, scale: 2 })\n  total: number;\n\n  @Column({ default: 'PENDING' })\n  status: string;\n\n  @CreateDateColumn()\n  createdAt: Date;\n}`
          },
          {
            name: 'order.controller.ts', type: 'file', path: 'src/orders/order.controller.ts', language: 'typescript', size: 1250, lines: 45,
            content: `import { Controller, Post, Get, Patch, Body, Param, Query } from '@nestjs/common';\nimport { OrderService } from './order.service';\nimport { CreateOrderDto } from './dto/create-order.dto';\nimport { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';\n\n@ApiTags('orders')\n@Controller('orders')\nexport class OrderController {\n  constructor(private readonly orderService: OrderService) {}\n\n  @Post()\n  @ApiOperation({ summary: 'Create a new order' })\n  create(@Body() dto: CreateOrderDto) {\n    return this.orderService.create(dto);\n  }\n\n  @Get(':id')\n  findOne(@Param('id') id: string) {\n    return this.orderService.findById(id);\n  }\n\n  @Get()\n  findByCustomer(@Query('customerId') customerId: string) {\n    return this.orderService.findByCustomer(customerId);\n  }\n\n  @Patch(':id/status')\n  updateStatus(@Param('id') id: string, @Body('status') status: string) {\n    return this.orderService.updateStatus(id, status);\n  }\n}`
          },
          {
            name: 'order.module.ts', type: 'file', path: 'src/orders/order.module.ts', language: 'typescript', size: 520, lines: 18,
            content: `import { Module } from '@nestjs/common';\nimport { TypeOrmModule } from '@nestjs/typeorm';\nimport { Order } from './order.entity';\nimport { OrderService } from './order.service';\nimport { OrderController } from './order.controller';\nimport { PricingModule } from '../pricing/pricing.module';\n\n@Module({\n  imports: [TypeOrmModule.forFeature([Order]), PricingModule],\n  controllers: [OrderController],\n  providers: [OrderService],\n  exports: [OrderService],\n})\nexport class OrderModule {}`
          },
        ]
      },
      {
        name: 'payments/', type: 'dir', path: 'src/payments/', children: [
          {
            name: 'payment.service.ts', type: 'file', path: 'src/payments/payment.service.ts', language: 'typescript', size: 1800, lines: 58,
            content: `import { Injectable, HttpService, Logger } from '@nestjs/common';\nimport { ConfigService } from '@nestjs/config';\nimport { InjectRepository } from '@nestjs/typeorm';\nimport { Repository } from 'typeorm';\nimport { Payment } from './payment.entity';\n\n@Injectable()\nexport class PaymentService {\n  private readonly logger = new Logger(PaymentService.name);\n\n  constructor(\n    private readonly http: HttpService,\n    private readonly config: ConfigService,\n    @InjectRepository(Payment)\n    private readonly paymentRepo: Repository<Payment>,\n  ) {}\n\n  async processPayment(orderId: string, amount: number, token: string) {\n    this.logger.log(\`Processing payment for order \${orderId}\`);\n    const gatewayUrl = this.config.get('PAYMENT_GATEWAY_URL');\n    const response = await this.http.post(\`\${gatewayUrl}/charge\`, {\n      orderId, amount, token,\n    }).toPromise();\n    \n    const payment = this.paymentRepo.create({\n      orderId, amount, status: response.data.status === 'OK' ? 'SUCCESS' : 'FAILED',\n      transactionId: response.data.id,\n    });\n    await this.paymentRepo.save(payment);\n    return { success: response.data.status === 'OK', transactionId: response.data.id };\n  }\n\n  async refund(paymentId: string) {\n    const payment = await this.paymentRepo.findOneOrFail({ where: { id: paymentId } });\n    // Process refund logic\n    payment.status = 'REFUNDED';\n    return this.paymentRepo.save(payment);\n  }\n}`
          },
          {
            name: 'payment.entity.ts', type: 'file', path: 'src/payments/payment.entity.ts', language: 'typescript', size: 620, lines: 24,
            content: `import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';\n\n@Entity('payments')\nexport class Payment {\n  @PrimaryGeneratedColumn('uuid')\n  id: string;\n\n  @Column()\n  orderId: string;\n\n  @Column('decimal', { precision: 10, scale: 2 })\n  amount: number;\n\n  @Column()\n  status: string;\n\n  @Column({ nullable: true })\n  transactionId: string;\n\n  @CreateDateColumn()\n  createdAt: Date;\n}`
          },
          {
            name: 'payment.controller.ts', type: 'file', path: 'src/payments/payment.controller.ts', language: 'typescript', size: 680, lines: 22,
            content: `import { Controller, Post, Body, Param } from '@nestjs/common';\nimport { PaymentService } from './payment.service';\n\n@Controller('payments')\nexport class PaymentController {\n  constructor(private readonly paymentService: PaymentService) {}\n\n  @Post()\n  process(@Body() dto: { orderId: string; amount: number; token: string }) {\n    return this.paymentService.processPayment(dto.orderId, dto.amount, dto.token);\n  }\n\n  @Post(':id/refund')\n  refund(@Param('id') id: string) {\n    return this.paymentService.refund(id);\n  }\n}`
          },
        ]
      },
      {
        name: 'customers/', type: 'dir', path: 'src/customers/', children: [
          {
            name: 'customer.service.ts', type: 'file', path: 'src/customers/customer.service.ts', language: 'typescript', size: 1100, lines: 38,
            content: `import { Injectable } from '@nestjs/common';\nimport { InjectRepository } from '@nestjs/typeorm';\nimport { Repository } from 'typeorm';\nimport { Customer } from './customer.entity';\n\n@Injectable()\nexport class CustomerService {\n  constructor(\n    @InjectRepository(Customer)\n    private readonly repo: Repository<Customer>,\n  ) {}\n\n  async findById(id: string): Promise<Customer> {\n    return this.repo.findOneOrFail({ where: { id } });\n  }\n\n  async findByEmail(email: string): Promise<Customer> {\n    return this.repo.findOneOrFail({ where: { email } });\n  }\n\n  async create(data: Partial<Customer>): Promise<Customer> {\n    const customer = this.repo.create(data);\n    return this.repo.save(customer);\n  }\n}`
          },
          {
            name: 'customer.entity.ts', type: 'file', path: 'src/customers/customer.entity.ts', language: 'typescript', size: 580, lines: 22,
            content: `import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';\n\n@Entity('customers')\nexport class Customer {\n  @PrimaryGeneratedColumn('uuid')\n  id: string;\n\n  @Column()\n  name: string;\n\n  @Column({ unique: true })\n  email: string;\n\n  @Column({ nullable: true })\n  phone: string;\n\n  @CreateDateColumn()\n  createdAt: Date;\n}`
          },
        ]
      },
      {
        name: 'notifications/', type: 'dir', path: 'src/notifications/', children: [
          {
            name: 'notification.service.ts', type: 'file', path: 'src/notifications/notification.service.ts', language: 'typescript', size: 950, lines: 34,
            content: `import { Injectable, Logger } from '@nestjs/common';\nimport { ConfigService } from '@nestjs/config';\n\n@Injectable()\nexport class NotificationService {\n  private readonly logger = new Logger(NotificationService.name);\n\n  constructor(private readonly config: ConfigService) {}\n\n  async sendEmail(to: string, subject: string, body: string): Promise<void> {\n    this.logger.log(\`Sending email to \${to}: \${subject}\`);\n    // Email provider integration\n  }\n\n  async sendOrderConfirmation(email: string, orderId: string): Promise<void> {\n    await this.sendEmail(email, 'Order Confirmed', \`Your order \${orderId} has been confirmed.\`);\n  }\n\n  async sendShippingNotification(email: string, orderId: string, trackingId: string): Promise<void> {\n    await this.sendEmail(email, 'Order Shipped', \`Order \${orderId} shipped. Tracking: \${trackingId}\`);\n  }\n}`
          },
        ]
      },
      {
        name: 'pricing/', type: 'dir', path: 'src/pricing/', children: [
          {
            name: 'discount.service.ts', type: 'file', path: 'src/pricing/discount.service.ts', language: 'typescript', size: 780, lines: 28,
            content: `import { Injectable } from '@nestjs/common';\n\ninterface OrderItem {\n  price: number;\n  quantity: number;\n}\n\n@Injectable()\nexport class DiscountService {\n  async calculateTotal(items: OrderItem[]): Promise<number> {\n    let total = 0;\n    for (const item of items) {\n      let itemTotal = item.price * item.quantity;\n      // Volume discount: 10% off for 10+ items\n      if (item.quantity > 10) {\n        itemTotal *= 0.9;\n      }\n      total += itemTotal;\n    }\n    return Math.round(total * 100) / 100;\n  }\n}`
          },
        ]
      },
      {
        name: 'common/', type: 'dir', path: 'src/common/', children: [
          { name: 'filters/', type: 'dir', path: 'src/common/filters/', children: [
            { name: 'http-exception.filter.ts', type: 'file', path: 'src/common/filters/http-exception.filter.ts', language: 'typescript', size: 420, lines: 16, content: `import { ExceptionFilter, Catch, ArgumentsHost, HttpException, Logger } from '@nestjs/common';\n\n@Catch(HttpException)\nexport class HttpExceptionFilter implements ExceptionFilter {\n  private readonly logger = new Logger(HttpExceptionFilter.name);\n\n  catch(exception: HttpException, host: ArgumentsHost) {\n    const ctx = host.switchToHttp();\n    const response = ctx.getResponse();\n    const status = exception.getStatus();\n    this.logger.error(\`HTTP \${status}: \${exception.message}\`);\n    response.status(status).json({ statusCode: status, message: exception.message });\n  }\n}` },
          ]},
          { name: 'guards/', type: 'dir', path: 'src/common/guards/', children: [
            { name: 'auth.guard.ts', type: 'file', path: 'src/common/guards/auth.guard.ts', language: 'typescript', size: 380, lines: 14, content: `import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';\n\n@Injectable()\nexport class AuthGuard implements CanActivate {\n  canActivate(context: ExecutionContext): boolean {\n    const request = context.switchToHttp().getRequest();\n    return !!request.headers.authorization;\n  }\n}` },
          ]},
        ]
      },
      {
        name: 'app.module.ts', type: 'file', path: 'src/app.module.ts', language: 'typescript', size: 950, lines: 30,
        content: `import { Module } from '@nestjs/common';\nimport { TypeOrmModule } from '@nestjs/typeorm';\nimport { ConfigModule } from '@nestjs/config';\nimport { OrderModule } from './orders/order.module';\nimport { PaymentModule } from './payments/payment.module';\nimport { CustomerModule } from './customers/customer.module';\nimport { NotificationModule } from './notifications/notification.module';\n\n@Module({\n  imports: [\n    ConfigModule.forRoot({ isGlobal: true }),\n    TypeOrmModule.forRoot({\n      type: 'postgres',\n      host: process.env.DB_HOST,\n      port: 5432,\n      database: process.env.DB_NAME,\n      autoLoadEntities: true,\n      synchronize: false,\n    }),\n    OrderModule,\n    PaymentModule,\n    CustomerModule,\n    NotificationModule,\n  ],\n})\nexport class AppModule {}`
      },
    ]
  },
  { name: 'package.json', type: 'file', path: 'package.json', language: 'json', size: 820, lines: 28, content: `{\n  "name": "order-system-modern",\n  "version": "1.0.0",\n  "dependencies": {\n    "@nestjs/common": "^10.0.0",\n    "@nestjs/core": "^10.0.0",\n    "@nestjs/typeorm": "^10.0.0",\n    "@nestjs/config": "^3.0.0",\n    "@nestjs/swagger": "^7.0.0",\n    "typeorm": "^0.3.0",\n    "pg": "^8.11.0",\n    "class-validator": "^0.14.0",\n    "class-transformer": "^0.5.0"\n  }\n}` },
  { name: 'Dockerfile', type: 'file', path: 'Dockerfile', language: 'dockerfile', size: 320, lines: 14, content: `FROM node:20-alpine AS build\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nRUN npm run build\n\nFROM node:20-alpine\nWORKDIR /app\nCOPY --from=build /app/dist ./dist\nCOPY --from=build /app/node_modules ./node_modules\nEXPOSE 3000\nCMD ["node", "dist/main.js"]` },
  { name: 'docker-compose.yml', type: 'file', path: 'docker-compose.yml', language: 'yaml', size: 480, lines: 22, content: `version: '3.8'\nservices:\n  app:\n    build: .\n    ports:\n      - '3000:3000'\n    environment:\n      - DB_HOST=postgres\n      - DB_NAME=orders\n    depends_on:\n      - postgres\n      - redis\n  postgres:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_DB: orders\n      POSTGRES_PASSWORD: secret\n  redis:\n    image: redis:7-alpine` },
  { name: 'tsconfig.json', type: 'file', path: 'tsconfig.json', language: 'json', size: 280, lines: 12, content: `{\n  "compilerOptions": {\n    "module": "commonjs",\n    "target": "ES2021",\n    "strict": true,\n    "esModuleInterop": true,\n    "outDir": "./dist",\n    "rootDir": "./src",\n    "declaration": true\n  }\n}` },
];

export function flattenFiles(nodes: CodeFile[]): CodeFile[] {
  const result: CodeFile[] = [];
  for (const node of nodes) {
    if (node.type === 'file') result.push(node);
    if (node.children) result.push(...flattenFiles(node.children));
  }
  return result;
}

export function totalLines(nodes: CodeFile[]): number {
  return flattenFiles(nodes).reduce((sum, f) => sum + (f.lines ?? 0), 0);
}

export function totalSize(nodes: CodeFile[]): number {
  return flattenFiles(nodes).reduce((sum, f) => sum + (f.size ?? 0), 0);
}
